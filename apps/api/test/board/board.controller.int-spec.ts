// The board's routes (criterion 6 of docs/specs/engine-optimisation.md), on a Nest app over the
// test database: the description, then a chunk and the preview atlas as stored, gzip and immutable
// for the current version, 404 for an old one.
import { gunzipSync } from 'node:zlib';
import { chunkSquares, decodeChunk } from '@applied/contracts/chunk';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PNG } from 'pngjs';
import { DataSource } from 'typeorm';
import { z } from 'zod';
import { sortIntoChunks } from '../../src/board/board.bake.js';
import { IMMUTABLE } from '../../src/board/board.controller.js';
import { BoardModule } from '../../src/board/board.module.js';
import { generateSquares } from '../../src/board/board.seed.js';
import { replaceSquares, type BoardSummary } from '../../src/board/board.store.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const description = z.object({
  version: z.number(),
  count: z.number(),
  bounds: z.object({ minX: z.number(), minY: z.number(), maxX: z.number(), maxY: z.number() }),
  chunks: z.array(z.object({ cx: z.number(), cy: z.number(), count: z.number() })),
  preview: z.object({ cx: z.number(), cy: z.number(), columns: z.number(), rows: z.number() }),
});

// 100 000 squares, 18 974 units a side: chunks (0..1, 0..1)
const SQUARES = generateSquares(100_000, 3);

let dataSource: DataSource;
let app: INestApplication;
let base: string;
let board: BoardSummary | null;

beforeAll(async () => {
  dataSource = await connect(testSettings());
  const moduleRef = await Test.createTestingModule({ imports: [BoardModule] })
    .useMocker((token) => (token === DataSource ? dataSource : undefined))
    .compile();
  app = moduleRef.createNestApplication();
  app.useLogger(false);
  await app.listen(0);
  base = `${await app.getUrl()}/v1/board`;
});

beforeEach(async () => {
  board = await replaceSquares(dataSource, SQUARES);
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
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(body.version).toBe(board?.version);
    expect(body.count).toBe(100_000);
    // Stored as real (float32): within its precision at 19 000 units
    for (const side of ['minX', 'minY', 'maxX', 'maxY'] as const) {
      expect(body.bounds[side]).toBeCloseTo(board?.bounds[side] ?? Number.NaN, 1);
    }
    expect(body.chunks).toEqual(
      sortIntoChunks(SQUARES).map(({ cx, cy, indices }) => ({ cx, cy, count: indices.length })),
    );
    expect(body.preview).toEqual({ cx: 0, cy: 0, columns: 3, rows: 3 });
  });

  it('describes the new version once a seed replaced the board', async () => {
    await fetch(base);
    const seeded = await replaceSquares(dataSource, generateSquares(2_000, 4));

    const body = description.parse(await (await fetch(base)).json());

    expect(body.version).toBe(seeded?.version);
    expect(body.count).toBe(2_000);
  });

  it('answers a count of 0 for an empty board', async () => {
    await replaceSquares(dataSource, generateSquares(0, 1));

    const response = await fetch(base);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ count: 0 });
  });
});

describe('GET /v1/board/:version/chunks/:cx/:cy', () => {
  it('answers the chunk as stored, gzipped, immutable', async () => {
    const response = await fetch(`${base}/${version()}/chunks/1/0`, {
      headers: { 'accept-encoding': 'gzip' },
    });
    // fetch ungzips the body itself; the stored chunk is read back to compare
    const chunk = decodeChunk(await response.arrayBuffer());
    const expected = sortIntoChunks(SQUARES).find(({ cx, cy }) => cx === 1 && cy === 0);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-encoding')).toBe('gzip');
    expect(response.headers.get('content-type')).toBe('application/octet-stream');
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE);
    expect([chunk.cx, chunk.cy, chunk.count]).toEqual([1, 0, expected?.indices.length]);
    expect(chunkSquares(chunk).color).toEqual(
      Uint32Array.from(expected?.indices ?? [], (i) => SQUARES.color[i] ?? 0),
    );
  });

  it('sends the stored bytes themselves, not gzipped again', async () => {
    const stored = z
      .array(z.object({ bytes: z.instanceof(Buffer) }))
      .parse(
        await dataSource.query('SELECT bytes FROM public.board_chunk WHERE cx = 0 AND cy = 0'),
      );
    const response = await fetch(`${base}/${version()}/chunks/0/0`);

    expect(Buffer.from(await response.arrayBuffer())).toEqual(
      gunzipSync(stored[0]?.bytes ?? Buffer.alloc(0)),
    );
    expect(response.headers.get('content-length')).toBe(String(stored[0]?.bytes.length));
  });

  it('ungzips the chunk for a client that refuses gzip', async () => {
    const response = await fetch(`${base}/${version()}/chunks/0/0`, {
      headers: { 'accept-encoding': 'identity' },
    });

    expect(response.headers.get('content-encoding')).toBeNull();
    expect(decodeChunk(await response.arrayBuffer()).count).toBeGreaterThan(0);
  });

  it('answers 404 for an old version, a chunk that does not exist, or a bad number', async () => {
    const old = String((board?.version ?? 0) - 1);

    expect((await fetch(`${base}/${old}/chunks/0/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/5/5`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/-1/0`)).status).toBe(404);
    expect((await fetch(`${base}/${version()}/chunks/a/0`)).status).toBe(400);
  });
});

describe('GET /v1/board/:version/preview.png', () => {
  it('answers the preview atlas as PNG, immutable', async () => {
    const response = await fetch(`${base}/${version()}/preview.png`);

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/png');
    expect(response.headers.get('cache-control')).toBe(IMMUTABLE);
    expect(PNG.sync.read(Buffer.from(await response.arrayBuffer())).width).toBe(3 * 256);
  });

  it('answers 404 for an old version', async () => {
    const old = String((board?.version ?? 0) - 1);

    expect((await fetch(`${base}/${old}/preview.png`)).status).toBe(404);
    expect((await fetch(`${base}/a/preview.png`)).status).toBe(400);
  });
});
