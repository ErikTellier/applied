// The board's routes (criterion 6 of docs/specs/engine-optimisation.md; criteria 2 to 4 of
// docs/specs/live-layer.md), on a Nest app over the test database: the description, then a chunk
// and the preview atlas as stored, gzip and immutable for the current revision, 404 for an old
// one; the batches of changes, written whole or not at all, and their bakes. The baker is
// replaced by a spy: the tests bake when they choose.
import { gunzipSync } from 'node:zlib';
import { CHUNK_SIZE, chunkBricks, decodeChunk } from '@applied/contracts/chunk';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PNG } from 'pngjs';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { allocateBricks, type Bricks } from '@applied/contracts/brick';
import { bakeBoard, bakePreview, sortIntoChunks } from '../../src/board/board.bake.js';
import { BoardBaker } from '../../src/board/board.baker.js';
import { IMMUTABLE } from '../../src/board/board.controller.js';
import { BoardModule } from '../../src/board/board.module.js';
import { bakeChanges, bakePreviewAgain } from '../../src/board/board.rebake.js';
import { generateBricks } from '../../src/board/board.seed.js';
import { replaceBricks, type BoardSummary } from '../../src/board/board.store.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const description = z.object({
  version: z.number(),
  title: z.string(),
  titleRev: z.number(),
  count: z.number(),
  bounds: z.object({ minX: z.number(), minY: z.number(), maxX: z.number(), maxY: z.number() }),
  seq: z.number(),
  baked: z.number(),
  chunks: z.array(z.object({ cx: z.number(), cy: z.number(), count: z.number(), rev: z.number() })),
  preview: z.object({
    cx: z.number(),
    cy: z.number(),
    columns: z.number(),
    rows: z.number(),
    rev: z.number(),
  }),
  live: z.array(
    z.object({
      id: z.number(),
      seq: z.number(),
      brick: z.record(z.string(), z.unknown()).nullable(),
    }),
  ),
});
const saved = z.object({ seq: z.number(), ids: z.record(z.string(), z.number()) });

// 20 000 bricks, 33 941 units a side: chunks (0..1, 0..1)
const BRICKS = generateBricks(20_000, 3);

let dataSource: DataSource;
let app: INestApplication;
let base: string;
let board: BoardSummary | null;
const baker = { changed: vi.fn() };

beforeAll(async () => {
  dataSource = await connect(testSettings());
  const moduleRef = await Test.createTestingModule({ imports: [BoardModule] })
    .useMocker((token) => (token === DataSource ? dataSource : undefined))
    .overrideProvider(BoardBaker)
    .useValue(baker)
    .compile();
  app = moduleRef.createNestApplication();
  app.useLogger(false);
  await app.listen(0);
  base = `${await app.getUrl()}/v1/board`;
});

beforeEach(async () => {
  board = await replaceBricks(dataSource, BRICKS);
  // The seed keeps the title: each test starts from the default
  await dataSource.query('UPDATE public.board SET title = DEFAULT');
});

afterAll(async () => {
  await app.close();
  await dataSource.destroy();
});

// The current version, as a path segment
function version(): string {
  return String(board?.version);
}

describe('GET /v1/board', () => {
  it('describes the board: version, count, bounds, its chunks row by row', async () => {
    const response = await fetch(base);
    const body = description.parse(await response.json());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(body.version).toBe(board?.version);
    expect(body.count).toBe(20_000);
    // Stored as real (float32): within its precision at 19 000 units
    for (const side of ['minX', 'minY', 'maxX', 'maxY'] as const) {
      expect(body.bounds[side]).toBeCloseTo(board?.bounds[side] ?? Number.NaN, 1);
    }
    expect(body.chunks).toEqual(
      sortIntoChunks(BRICKS).map(({ cx, cy, indices }) => ({
        cx,
        cy,
        count: indices.length,
        rev: 0,
      })),
    );
    expect(body.preview).toEqual({ cx: 0, cy: 0, columns: 2, rows: 2, rev: 0 });
    expect([body.seq, body.baked, body.live]).toEqual([0, 0, []]);
  });

  it('describes the new version once a seed replaced the board', async () => {
    await fetch(base);
    const seeded = await replaceBricks(dataSource, generateBricks(2_000, 4));

    const body = description.parse(await (await fetch(base)).json());

    expect(body.version).toBe(seeded.version);
    expect(body.count).toBe(2_000);
  });

  it('describes an empty board: no chunk, bounds 0, a preview of the background', async () => {
    const emptied = await replaceBricks(dataSource, generateBricks(0, 1));

    const response = await fetch(base);
    const body = description.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      version: emptied.version,
      count: 0,
      bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
      chunks: [],
      preview: { cx: 0, cy: 0, columns: 1, rows: 1 },
    });
    expect(
      (await fetch(`${base}/${String(body.version)}/preview/${String(body.preview.rev)}.png`))
        .status,
    ).toBe(200);
  });
});

describe('PUT /v1/board/title (interface-shell.md, criterion 6)', () => {
  const put = (body: unknown): Promise<Response> =>
    fetch(`${base}/title`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });

  it('saves the title trimmed; the description and its ETag change', async () => {
    const before = await fetch(base);
    const response = await put({ title: '  Architecture du paiement  ' });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ title: 'Architecture du paiement' });

    const after = await fetch(base);

    expect(description.parse(await after.json()).title).toBe('Architecture du paiement');
    expect(after.headers.get('etag')).not.toBe(before.headers.get('etag'));
  });

  it('refuses an empty title, a longer one, or none, changing nothing', async () => {
    for (const body of [{ title: '   ' }, { title: 'a'.repeat(101) }, {}, { title: 4 }]) {
      expect((await put(body)).status).toBe(400);
    }

    expect(description.parse(await (await fetch(base)).json()).title).toBe('Tableau sans titre');
  });
});

describe('GET /v1/board/:version/chunks/:cx/:cy/:rev', () => {
  it('answers the chunk as stored, gzipped, immutable', async () => {
    const response = await fetch(`${base}/${version()}/chunks/1/0/0`, {
      headers: { 'accept-encoding': 'gzip' },
    });
    // fetch ungzips the body itself; the stored chunk is read back to compare
    const chunk = decodeChunk(await response.arrayBuffer());
    const expected = sortIntoChunks(BRICKS).find(({ cx, cy }) => cx === 1 && cy === 0);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE);
    expect([chunk.cx, chunk.cy, chunk.count]).toEqual([1, 0, expected?.indices.length]);
    expect(chunkBricks(chunk).text).toEqual(
      Array.from(expected?.indices ?? [], (i) => BRICKS.text[i]),
    );
  });

  it('sends the stored bytes themselves, not gzipped again', async () => {
    const stored = z
      .array(z.object({ bytes: z.instanceof(Buffer) }))
      .parse(
        await dataSource.query('SELECT bytes FROM public.board_chunk WHERE cx = 0 AND cy = 0'),
      );
    const response = await fetch(`${base}/${version()}/chunks/0/0/0`);

    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      gunzipSync(stored[0]?.bytes ?? Buffer.alloc(0)),
    );
    expect(response.headers.get('content-length')).toBe(String(stored[0]?.bytes.length));
  });

  it('ungzips the chunk for a client that refuses gzip', async () => {
    const response = await fetch(`${base}/${version()}/chunks/0/0/0`, {
      headers: { 'accept-encoding': 'identity' },
    });

    expect(response.headers.get('content-encoding')).toBeNull();
    expect(decodeChunk(await response.arrayBuffer()).count).toBeGreaterThan(0);
  });

  it('answers 404 for an old version, a chunk that does not exist, or a bad number', async () => {
    const old = String((board?.version ?? 0) - 1);

    expect((await fetch(`${base}/${old}/chunks/0/0/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/5/5/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/-1/0/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/a/0/0`)).status).toBe(400);
  });
});

describe('GET /v1/board/:version/preview/:rev.png', () => {
  it('answers the preview atlas as PNG, immutable', async () => {
    const response = await fetch(`${base}/${version()}/preview/0.png`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE);
    expect(PNG.sync.read(Buffer.from(await response.arrayBuffer())).width).toBe(2 * 512);
  });

  it('answers 404 for an old version', async () => {
    const old = String((board?.version ?? 0) - 1);

    expect((await fetch(`${base}/${old}/preview/0.png`)).status).toBe(404);
    expect((await fetch(`${base}/a/preview/0.png`)).status).toBe(400);
  });
});

// A brick of the batches' tests: a plain one at (x, y)
const plain = (x: number, y: number): Record<string, unknown> => ({
  x,
  y,
  width: 120,
  height: 60,
  fill: 3,
  border: 1,
  dashed: false,
  text: 'Nouveau',
  textSize: 1,
});

// The batch posted to the current version (or the one given)
async function post(changes: unknown[], at = version()): Promise<Response> {
  return fetch(`${base}/${at}/changes`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ changes }),
  });
}

// How many bricks and logged changes the database holds
async function counts(): Promise<[number, number]> {
  const [row] = z.array(z.object({ bricks: z.coerce.number(), changes: z.coerce.number() })).parse(
    await dataSource.query(
      `SELECT (SELECT count(*) FROM public.brick) AS bricks,
           (SELECT count(*) FROM public.brick_change) AS changes`,
    ),
  );

  return [row?.bricks ?? -1, row?.changes ?? -1];
}

// The id of the first seeded brick in chunk (cx, cy) (ids follow the seed's order from 1)
function idIn(cx: number, cy: number): number {
  const chunk = sortIntoChunks(BRICKS).find((place) => place.cx === cx && place.cy === cy);

  return (chunk?.indices[0] ?? -1) + 1;
}

describe('POST /v1/board/:version/changes', () => {
  it('writes the bricks and the log in one batch, the created bricks’ ids by reference', async () => {
    baker.changed.mockClear();
    const moved = idIn(0, 0);
    const deleted = idIn(1, 0);

    const response = await post([
      { op: 'create', ref: 'new', brick: plain(100, 200) },
      { op: 'update', id: moved, fields: { x: 40_000, y: 40_000 } },
      { op: 'update', id: moved, fields: { text: 'Déplacé' } },
      { op: 'delete', id: deleted },
    ]);
    const body = saved.parse(await response.json());

    expect(response.status).toBe(200);
    expect(body.ids['new']).toBe(20_001);
    expect(body.seq).toBe(4);
    expect(await counts()).toEqual([20_000, 4]);
    expect(baker.changed).toHaveBeenCalledOnce();

    // Described live: each brick's last state once, or its deletion
    const described = await fetch(base);
    const live = description.parse(await described.json());

    expect([live.seq, live.baked]).toEqual([4, 0]);
    expect(live.live).toEqual([
      { id: moved, seq: 3, brick: { ...plain(40_000, 40_000), ...pickOf(moved), text: 'Déplacé' } },
      { id: deleted, seq: 4, brick: null },
      { id: 20_001, seq: 1, brick: plain(100, 200) },
    ]);

    // Unchanged: 304 to its ETag
    const again = await fetch(base, {
      headers: { 'if-none-match': described.headers.get('etag') ?? '' },
    });

    expect(again.status).toBe(304);
  });

  it('writes nothing of a batch with one bad change', async () => {
    const good = { op: 'create', ref: 'a', brick: plain(0, 0) };

    expect((await post([good, { op: 'update', id: 1, fields: { width: 10 } }])).status).toBe(400);
    expect((await post([good, { op: 'delete', id: 999_999 }])).status).toBe(404);
    expect((await post([good], String((board?.version ?? 0) - 1))).status).toBe(409);
    expect(await counts()).toEqual([20_000, 0]);
  });
});

// The seeded brick i's fields a move leaves as they were (its size a real, read back as its
// shortest decimal: the same float32)
function pickOf(id: number): Record<string, unknown> {
  const i = id - 1;

  return {
    width: expect.closeTo(BRICKS.width[i] ?? 0, 4),
    height: expect.closeTo(BRICKS.height[i] ?? 0, 4),
    fill: BRICKS.fill[i],
    border: BRICKS.border[i],
    dashed: BRICKS.dashed[i] === 1,
    textSize: BRICKS.textSize[i],
  };
}

describe('baking the changes again', () => {
  it('bakes the chunks touched as a full bake would, keeps the others, empties the log', async () => {
    const before = description.parse(await (await fetch(base)).json());
    const moved = idIn(0, 0);
    await post([{ op: 'update', id: moved, fields: { x: 40_000, y: 40_000 } }]);

    expect(await bakeChanges(dataSource)).toEqual({ baked: 1, chunks: 2 });

    const after = description.parse(await (await fetch(base)).json());
    const full = bakeBoard(await readAllBricks());

    expect([after.baked, after.seq, after.live]).toEqual([1, 1, []]);
    expect(await counts()).toEqual([20_000, 0]);
    expect(after.chunks.map(({ cx, cy, rev }) => [cx, cy, rev])).toEqual([
      [0, 0, 1],
      [1, 0, 0],
      [0, 1, 0],
      [1, 1, 1],
    ]);
    expect(after.chunks.map(({ count }) => count)).toEqual(full.chunks.map(({ count }) => count));
    for (const chunk of full.chunks) {
      const stored = z
        .array(z.object({ bytes: z.instanceof(Buffer) }))
        .parse(
          await dataSource.query('SELECT bytes FROM public.board_chunk WHERE cx = $1 AND cy = $2', [
            chunk.cx,
            chunk.cy,
          ]),
        );

      expect(stored[0]?.bytes).toEqual(chunk.bytes);
    }

    // The old revision of a chunk baked again is gone, the new one served
    expect((await fetch(`${base}/${version()}/chunks/0/0/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/0/0/1`)).status).toBe(200);
    expect(before.chunks).toHaveLength(4);
  });

  it('paints the tiles of the chunks baked into the preview, with the last bake’s revision', async () => {
    await post([{ op: 'delete', id: idIn(1, 1) }]);
    await bakeChanges(dataSource);

    expect(await bakePreviewAgain(dataSource)).toBe(true);

    const after = description.parse(await (await fetch(base)).json());

    expect(after.preview.rev).toBe(1);
    expect(samePixels(await storedPreview(), await readAllBricks())).toBe(true);
    expect(await dataSource.query('SELECT * FROM public.board_preview_dirty')).toEqual([]);
    expect((await fetch(`${base}/${version()}/preview/1.png`)).status).toBe(200);
    expect((await fetch(`${base}/${version()}/preview/0.png`)).status).toBe(404);
    expect(await bakePreviewAgain(dataSource)).toBe(false);
  });

  it('paints again every tile a brick covered and covers, moved across a chunk’s edge', async () => {
    const moved = idIn(0, 0);
    await post([
      {
        op: 'update',
        id: moved,
        fields: { x: CHUNK_SIZE - 100, y: CHUNK_SIZE - 50, width: 400, height: 400 },
      },
    ]);
    await bakeChanges(dataSource);

    expect(
      await dataSource.query('SELECT cx, cy FROM public.board_preview_dirty ORDER BY cy, cx'),
    ).toEqual(
      expect.arrayContaining([
        { cx: 0, cy: 0 },
        { cx: 1, cy: 0 },
        { cx: 0, cy: 1 },
        { cx: 1, cy: 1 },
      ]),
    );
    expect(await bakePreviewAgain(dataSource)).toBe(true);
    expect(samePixels(await storedPreview(), await readAllBricks())).toBe(true);
  });

  it('bakes the whole preview when no chunk baked is recorded', async () => {
    await post([{ op: 'update', id: idIn(0, 0), fields: { fill: 5 } }]);
    await bakeChanges(dataSource);
    await dataSource.query('DELETE FROM public.board_preview_dirty');

    expect(await bakePreviewAgain(dataSource)).toBe(true);

    const [stored] = z
      .array(z.object({ png: z.instanceof(Buffer) }))
      .parse(await dataSource.query('SELECT png FROM public.board_preview'));
    expect(stored?.png.equals(bakePreview(await readAllBricks())?.png ?? Buffer.alloc(0))).toBe(
      true,
    );
  });
});

// The preview atlas the database holds
async function storedPreview(): Promise<Buffer> {
  const [stored] = z
    .array(z.object({ png: z.instanceof(Buffer) }))
    .parse(await dataSource.query('SELECT png FROM public.board_preview'));

  if (!stored) {
    throw new Error('No preview');
  }

  return stored.png;
}

// Whether an atlas shows the same colours, pixel for pixel, as the whole preview of the bricks
// (its palette may be ordered otherwise, and its compression differ)
function samePixels(png: Buffer, bricks: Bricks): boolean {
  const whole = bakePreview(bricks);

  if (!whole) {
    return false;
  }

  const [a, b] = [PNG.sync.read(png), PNG.sync.read(whole.png)];
  return a.width === b.width && a.height === b.height && a.data.equals(b.data);
}

// Every brick of the database, in id order
async function readAllBricks(): Promise<Bricks> {
  const rows = z
    .array(
      z.object({
        x: z.number(),
        y: z.number(),
        width: z.number(),
        height: z.number(),
        fill: z.number(),
        border: z.number(),
        dashed: z.boolean(),
        text: z.string(),
        text_size: z.number(),
      }),
    )
    .parse(
      await dataSource.query(
        'SELECT x, y, width, height, fill, border, dashed, text, text_size FROM public.brick ORDER BY id',
      ),
    );
  const bricks = allocateBricks(rows.length);

  rows.forEach((row, i) => {
    bricks.x[i] = row.x;
    bricks.y[i] = row.y;
    bricks.width[i] = row.width;
    bricks.height[i] = row.height;
    bricks.fill[i] = row.fill;
    bricks.border[i] = row.border;
    bricks.dashed[i] = row.dashed ? 1 : 0;
    bricks.text[i] = row.text;
    bricks.textSize[i] = row.text_size;
  });

  return bricks;
}
