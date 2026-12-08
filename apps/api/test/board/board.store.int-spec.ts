// Filling the board (criterion 8 of docs/specs/whiteboard-engine.md, criteria 3 and 7 of
// engine-optimisation.md, criterion 5 of brick.md), on PostgreSQL: the board holds exactly the
// bricks generated, in their order, the `board` row describes them, the chunks and preview atlas are baked the same for the
// same arguments, and a failure leaves the previous board as it was.
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { MAX_BRICK_SIDE, MIN_BRICK_SIDE } from '@applied/contracts/brick';
import { DEFAULT_TITLE } from '@applied/contracts/title';
import { generateBricks, MAX_HEIGHT } from '../../src/board/board.seed.js';
import { gunzipSync } from 'node:zlib';
import { chunkBricks, decodeChunk } from '@applied/contracts/chunk';
import { PNG } from 'pngjs';
import { sortIntoChunks } from '../../src/board/board.bake.js';
import { boardSide } from '../../src/board/board.seed.js';
import {
  AssetCache,
  ensureBoard,
  readBoardSince,
  replaceBricks,
  writeTitle,
} from '../../src/board/board.store.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const brickRows = z.array(
  z.object({
    id: z.coerce.number(),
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
);

const boardRows = z.array(
  z.object({
    version: z.coerce.number(),
    count: z.number(),
    min_x: z.number(),
    min_y: z.number(),
    max_x: z.number(),
    max_y: z.number(),
  }),
);
const countRows = z.array(z.object({ count: z.number() }));

let dataSource: DataSource;

// The `board` row, if any
async function readBoardRow(): Promise<z.infer<typeof boardRows>> {
  return boardRows.parse(await dataSource.query('SELECT * FROM public.board'));
}

async function countOf(sql: string): Promise<number> {
  return countRows.parse(await dataSource.query(sql))[0]?.count ?? -1;
}

beforeAll(async () => {
  dataSource = await connect(testSettings());
});

afterAll(async () => {
  await dataSource.destroy();
});

// Every brick of the board, in id order
async function readBoard(): Promise<z.infer<typeof brickRows>> {
  return brickRows.parse(
    await dataSource.query(
      'SELECT id, x, y, width, height, fill, border, dashed, text, text_size FROM public.brick ORDER BY id',
    ),
  );
}

describe('replaceBricks', () => {
  it('fills the board with exactly the bricks generated, in their order', async () => {
    const bricks = generateBricks(25_000, 7);

    await replaceBricks(dataSource, bricks);
    const rows = await readBoard();

    expect(rows).toHaveLength(25_000);
    expect(rows.map((row) => row.id)).toEqual(Array.from({ length: 25_000 }, (_, i) => i + 1));
    expect(Float32Array.from(rows.map((row) => row.x))).toEqual(bricks.x);
    expect(Float32Array.from(rows.map((row) => row.y))).toEqual(bricks.y);
    expect(Float32Array.from(rows.map((row) => row.width))).toEqual(bricks.width);
    expect(Float32Array.from(rows.map((row) => row.height))).toEqual(bricks.height);
    expect(Uint8Array.from(rows.map((row) => row.fill))).toEqual(bricks.fill);
    expect(Uint8Array.from(rows.map((row) => row.border))).toEqual(bricks.border);
    expect(Uint8Array.from(rows.map((row) => (row.dashed ? 1 : 0)))).toEqual(bricks.dashed);
    expect(Uint8Array.from(rows.map((row) => row.text_size))).toEqual(bricks.textSize);
    expect(rows.map((row) => row.text)).toEqual(bricks.text);
  });

  it("keeps every brick within a brick's limits", async () => {
    await replaceBricks(dataSource, generateBricks(5_000, 3));

    const rows = await readBoard();

    expect(
      rows.every(
        (row) =>
          Math.min(row.width, row.height) >= MIN_BRICK_SIDE &&
          Math.max(row.width, row.height) <= MAX_BRICK_SIDE,
      ),
    ).toBe(true);
  });

  it('gives back a text holding the characters COPY escapes', async () => {
    const bricks = generateBricks(3, 1);
    bricks.text[0] = 'a\\b\tc\nd\re';
    bricks.text[1] = '\\N';
    bricks.text[2] = '';

    await replaceBricks(dataSource, bricks);

    expect((await readBoard()).map((row) => row.text)).toEqual(bricks.text);
  });

  it('replaces the previous board, whatever it held', async () => {
    await replaceBricks(dataSource, generateBricks(3_000, 1));

    await replaceBricks(dataSource, generateBricks(10, 1));

    expect(await readBoard()).toHaveLength(10);
  });

  it('gives identical rows for the same count and seed', async () => {
    await replaceBricks(dataSource, generateBricks(2_000, 42));
    const first = await readBoard();

    await replaceBricks(dataSource, generateBricks(2_000, 42));

    expect(await readBoard()).toEqual(first);
  });

  it('writes no brick for a count of 0', async () => {
    await replaceBricks(dataSource, generateBricks(0, 1));

    expect(await readBoard()).toHaveLength(0);
  });
});

describe('replaceBricks, the board row', () => {
  it('describes the bricks written: count and extents', async () => {
    const bricks = generateBricks(3_000, 8);
    let minX = Infinity;
    let maxX = -Infinity;

    for (let i = 0; i < bricks.x.length; i++) {
      minX = Math.min(minX, bricks.x[i] ?? 0);
      maxX = Math.max(maxX, (bricks.x[i] ?? 0) + (bricks.width[i] ?? 0));
    }

    const summary = await replaceBricks(dataSource, generateBricks(3_000, 8));
    const [row] = await readBoardRow();

    expect(row?.count).toBe(3_000);
    expect(row?.min_x).toBeCloseTo(minX, 2);
    expect(row?.max_x).toBeCloseTo(maxX, 2);
    expect(row?.max_y).toBeLessThanOrEqual(boardSide(3_000) + MAX_HEIGHT);
    expect(summary.version).toBe(row?.version);
    expect(summary.count).toBe(3_000);
    expect(summary.bounds.minX).toBe(minX);
    expect(summary.bounds.maxX).toBe(maxX);
  });

  it('gives each seed a new version', async () => {
    const first = await replaceBricks(dataSource, generateBricks(10, 1));
    const second = await replaceBricks(dataSource, generateBricks(10, 1));

    expect(second.version).toBeGreaterThan(first.version);
  });

  it('writes an empty board: count 0, bounds 0, no chunk, a preview of the background', async () => {
    await replaceBricks(dataSource, generateBricks(10, 1));

    const summary = await replaceBricks(dataSource, generateBricks(0, 1));
    const [row] = await readBoardRow();

    expect(summary).toMatchObject({ count: 0, chunks: 0 });
    expect(summary.preview).toEqual({ cx: 0, cy: 0, columns: 1, rows: 1 });
    expect(row).toMatchObject({ count: 0, min_x: 0, min_y: 0, max_x: 0, max_y: 0 });
    expect(await countOf('SELECT count(*)::integer AS count FROM public.board_preview')).toBe(1);
    expect(await countOf('SELECT count(*)::integer AS count FROM public.board_chunk')).toBe(0);
  });

  it('keeps the title of the board it replaces, the default for the first', async () => {
    await dataSource.query('TRUNCATE public.board');
    await replaceBricks(dataSource, generateBricks(10, 1));

    expect(await titleOf()).toBe(DEFAULT_TITLE);

    await writeTitle(dataSource, 'Architecture du paiement');
    await replaceBricks(dataSource, generateBricks(20, 1));

    expect(await titleOf()).toBe('Architecture du paiement');
  });

  it('rebuilds the cell index', async () => {
    await replaceBricks(dataSource, generateBricks(10, 1));

    expect(
      await countOf(
        `SELECT count(*)::integer AS count FROM pg_indexes WHERE indexname = 'brick_cell_idx'`,
      ),
    ).toBe(1);
  });

  it('leaves the previous board as it was when a brick is refused', async () => {
    await replaceBricks(dataSource, generateBricks(500, 3));
    const before = await readBoardRow();
    const broken = generateBricks(100, 4);
    // A width of 0 breaks the table's CHECK
    broken.width[99] = 0;

    await expect(replaceBricks(dataSource, broken)).rejects.toThrow(/brick_width_check/);
    expect(await readBoard()).toHaveLength(500);
    expect(await readBoardRow()).toEqual(before);
  });
});

describe('replaceBricks, the baked board', () => {
  const chunkRows = z.array(
    z.object({ cx: z.number(), cy: z.number(), count: z.number(), bytes: z.instanceof(Buffer) }),
  );
  const previewRows = z.array(
    z.object({
      cx: z.number(),
      cy: z.number(),
      columns: z.number(),
      rows: z.number(),
      png: z.instanceof(Buffer),
    }),
  );

  async function readChunks(): Promise<z.infer<typeof chunkRows>> {
    return chunkRows.parse(
      await dataSource.query('SELECT cx, cy, count, bytes FROM public.board_chunk ORDER BY cy, cx'),
    );
  }

  async function readPreview(): Promise<z.infer<typeof previewRows>> {
    return previewRows.parse(
      await dataSource.query('SELECT cx, cy, columns, rows, png FROM public.board_preview'),
    );
  }

  it('stores every brick in the gzipped chunk of its top-left corner, in id order', async () => {
    // 20 000 bricks: a board 33 941 units a side, 2 × 2 chunks
    const bricks = generateBricks(20_000, 5);

    const summary = await replaceBricks(dataSource, bricks);
    const chunks = await readChunks();

    expect(chunks.map(({ cx, cy }) => [cx, cy])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(chunks.reduce((sum, chunk) => sum + chunk.count, 0)).toBe(20_000);
    expect(summary.chunks).toBe(4);

    for (const { cx, cy, count, bytes } of chunks) {
      const chunk = decodeChunk(new Uint8Array(gunzipSync(bytes)).buffer);
      const expected = sortIntoChunks(bricks).find((c) => c.cx === cx && c.cy === cy);
      const indices = Array.from(expected?.indices ?? []);
      const decoded = chunkBricks(chunk);

      expect([chunk.cx, chunk.cy, chunk.count]).toEqual([cx, cy, count]);
      expect(decoded.fill).toEqual(Uint8Array.from(indices, (i) => bricks.fill[i] ?? 0));
      expect(decoded.text).toEqual(indices.map((i) => bricks.text[i]));
    }
  });

  it('stores one PNG preview atlas, a 512-pixel tile a chunk its bricks reach', async () => {
    const summary = await replaceBricks(dataSource, generateBricks(20_000, 5));

    const [preview, ...others] = await readPreview();
    const image = PNG.sync.read(preview?.png ?? Buffer.alloc(0));

    expect(others).toEqual([]);
    // Chunks (0..1, 0..1) and the neighbours right and below their bricks may overhang
    expect(preview).toMatchObject({ cx: 0, cy: 0, columns: 2, rows: 2 });
    expect([image.width, image.height]).toEqual([2 * 512, 2 * 512]);
    expect(summary.preview).toEqual({ cx: 0, cy: 0, columns: 2, rows: 2 });
    expect(summary.previewBytes).toBe(preview?.png.length);
  });

  it('bakes identical chunks and preview for the same count and seed (criterion 7)', async () => {
    await replaceBricks(dataSource, generateBricks(20_000, 9));
    const chunks = await readChunks();
    const preview = await readPreview();

    await replaceBricks(dataSource, generateBricks(20_000, 9));

    expect(await readChunks()).toEqual(chunks);
    expect(await readPreview()).toEqual(preview);
  });
});

describe('readBoardSince', () => {
  it('keeps the description it was given while the board’s state is the same', async () => {
    await replaceBricks(dataSource, generateBricks(1_000, 2));
    const known = await readBoardSince(dataSource, null);

    expect(known?.description.count).toBe(1_000);
    expect(await readBoardSince(dataSource, known)).toBe(known);
  });

  it('reads the description again once a seed wrote a new version, or emptied the board', async () => {
    await replaceBricks(dataSource, generateBricks(1_000, 2));
    const known = await readBoardSince(dataSource, null);
    const summary = await replaceBricks(dataSource, generateBricks(2_000, 2));

    const read = await readBoardSince(dataSource, known);

    expect(read?.description.version).toBe(summary.version);
    expect(read?.description.count).toBe(2_000);

    const emptied = await replaceBricks(dataSource, generateBricks(0, 2));
    const empty = await readBoardSince(dataSource, read);

    expect(empty?.description).toMatchObject({ version: emptied.version, count: 0 });
  });

  it('reads the description again once the title changed, its tag too', async () => {
    await replaceBricks(dataSource, generateBricks(10, 2));
    const known = await readBoardSince(dataSource, null);

    expect(await writeTitle(dataSource, 'Flux de commande')).toBe('Flux de commande');
    const read = await readBoardSince(dataSource, known);

    expect(read?.description.title).toBe('Flux de commande');
    expect(read?.state.tag).not.toBe(known?.state.tag);
    expect(read?.state.titleRev).toBe((known?.state.titleRev ?? 0) + 1);
  });

  it('reads null while there is no board; ensureBoard writes an empty one, once', async () => {
    await dataSource.query('TRUNCATE public.board');

    expect(await readBoardSince(dataSource, null)).toBeNull();
    expect(await writeTitle(dataSource, 'Sans tableau')).toBeNull();

    await ensureBoard(dataSource);
    const first = await readBoardSince(dataSource, null);
    await ensureBoard(dataSource);

    expect(first?.description).toMatchObject({ count: 0, title: DEFAULT_TITLE });
    expect((await readBoardSince(dataSource, null))?.description.version).toBe(
      first?.description.version,
    );
  });
});

// The board's title, as stored
async function titleOf(): Promise<string | undefined> {
  const [row] = z
    .array(z.object({ title: z.string() }))
    .parse(await dataSource.query('SELECT title FROM public.board'));

  return row?.title;
}

describe('AssetCache', () => {
  // 20 000 bricks: chunks (0..1, 0..1)
  const BRICKS = generateBricks(20_000, 6);

  // The chunk (cx, cy) as stored
  async function storedChunk(cx: number, cy: number): Promise<Buffer | undefined> {
    const rows = z
      .array(z.object({ bytes: z.instanceof(Buffer) }))
      .parse(
        await dataSource.query('SELECT bytes FROM public.board_chunk WHERE cx = $1 AND cy = $2', [
          cx,
          cy,
        ]),
      );

    return rows[0]?.bytes;
  }

  it('answers the stored chunk, then the same bytes from memory with one query', async () => {
    const board = await replaceBricks(dataSource, BRICKS);
    const version = board.version;
    const stored = await storedChunk(1, 0);
    const cache = new AssetCache(dataSource);
    const query = vi.spyOn(dataSource, 'query');

    const first = await cache.chunk(version, 1, 0, 0);
    // The state, then the bytes
    expect(query).toHaveBeenCalledTimes(2);
    const again = await cache.chunk(version, 1, 0, 0);

    expect(first).toEqual(stored);
    expect(again).toBe(first);
    // The state only
    expect(query).toHaveBeenCalledTimes(3);
    query.mockRestore();
  });

  it('answers undefined for another version, null for a chunk that does not exist', async () => {
    const board = await replaceBricks(dataSource, BRICKS);
    const version = board.version;
    const cache = new AssetCache(dataSource);

    expect(await cache.chunk(version - 1, 0, 0, 0)).toBeUndefined();
    expect(await cache.chunk(version, 50, 50, 0)).toBeNull();
  });

  it('answers the new version’s chunks once a seed replaced the board, the old one’s no more', async () => {
    const before = await replaceBricks(dataSource, BRICKS);
    const cache = new AssetCache(dataSource);
    await cache.chunk(before.version, 0, 0, 0);
    const after = await replaceBricks(dataSource, generateBricks(20_000, 7));

    expect(await cache.chunk(before.version, 0, 0, 0)).toBeUndefined();
    expect(await cache.chunk(after.version, 0, 0, 0)).toEqual(await storedChunk(0, 0));
  });

  it('keeps the preview atlas as well, apart from the chunks', async () => {
    const board = await replaceBricks(dataSource, BRICKS);
    const version = board.version;
    const [stored] = z
      .array(z.object({ png: z.instanceof(Buffer) }))
      .parse(await dataSource.query('SELECT png FROM public.board_preview'));
    const cache = new AssetCache(dataSource);
    await cache.chunk(version, 0, 0, 0);
    const query = vi.spyOn(dataSource, 'query');

    const first = await cache.preview(version, 0);
    const again = await cache.preview(version, 0);

    expect(first).toEqual(stored?.png);
    expect(again).toBe(first);
    // The state and the atlas, then the state only
    expect(query).toHaveBeenCalledTimes(3);
    expect(await cache.preview(version - 1, 0)).toBeUndefined();
    query.mockRestore();
  });
});
