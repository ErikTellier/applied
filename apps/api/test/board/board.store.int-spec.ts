// Filling the board (criterion 8 of docs/specs/whiteboard-engine.md, criteria 3 and 7 of
// engine-optimisation.md), on PostgreSQL: the board holds exactly the squares generated, in their
// order, the `board` row describes them, the chunks and preview atlas are baked the same for the
// same arguments, and a failure leaves the previous board as it was.
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { generateSquares, MAX_SIZE, MIN_SIZE } from '../../src/board/board.seed.js';
import { gunzipSync } from 'node:zlib';
import { chunkSquares, decodeChunk } from '@applied/contracts/chunk';
import { PNG } from 'pngjs';
import { sortIntoChunks } from '../../src/board/board.bake.js';
import { boardSide } from '../../src/board/board.seed.js';
import { AssetCache, readBoardSince, replaceSquares } from '../../src/board/board.store.js';
import { connect, testSettings } from '../database/test-database.harness.js';

const squareRows = z.array(
  z.object({
    id: z.coerce.number(),
    x: z.number(),
    y: z.number(),
    size: z.number(),
    color: z.number(),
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

// Every square of the board, in id order
async function readBoard(): Promise<z.infer<typeof squareRows>> {
  return squareRows.parse(
    await dataSource.query('SELECT id, x, y, size, color FROM public.square ORDER BY id'),
  );
}

describe('replaceSquares', () => {
  it('fills the board with exactly the squares generated, in their order', async () => {
    const squares = generateSquares(25_000, 7);

    await replaceSquares(dataSource, squares);
    const rows = await readBoard();

    expect(rows).toHaveLength(25_000);
    expect(rows.map((row) => row.id)).toEqual(Array.from({ length: 25_000 }, (_, i) => i + 1));
    expect(Float32Array.from(rows.map((row) => row.x))).toEqual(squares.x);
    expect(Float32Array.from(rows.map((row) => row.y))).toEqual(squares.y);
    expect(Float32Array.from(rows.map((row) => row.size))).toEqual(squares.size);
    expect(Uint32Array.from(rows.map((row) => row.color))).toEqual(squares.color);
  });

  it('keeps the sizes within 10 to 40 units', async () => {
    await replaceSquares(dataSource, generateSquares(5_000, 3));

    const rows = await readBoard();

    expect(rows.every((row) => row.size >= MIN_SIZE && row.size <= MAX_SIZE)).toBe(true);
  });

  it('replaces the previous board, whatever it held', async () => {
    await replaceSquares(dataSource, generateSquares(3_000, 1));

    await replaceSquares(dataSource, generateSquares(10, 1));

    expect(await readBoard()).toHaveLength(10);
  });

  it('gives identical rows for the same count and seed', async () => {
    await replaceSquares(dataSource, generateSquares(2_000, 42));
    const first = await readBoard();

    await replaceSquares(dataSource, generateSquares(2_000, 42));

    expect(await readBoard()).toEqual(first);
  });

  it('empties the board for a count of 0', async () => {
    await replaceSquares(dataSource, generateSquares(0, 1));

    expect(await readBoard()).toHaveLength(0);
  });
});

describe('replaceSquares, the board row', () => {
  it('describes the squares written: count and extents', async () => {
    const squares = generateSquares(3_000, 8);
    let minX = Infinity;
    let maxX = -Infinity;

    for (let i = 0; i < squares.x.length; i++) {
      minX = Math.min(minX, squares.x[i] ?? 0);
      maxX = Math.max(maxX, (squares.x[i] ?? 0) + (squares.size[i] ?? 0));
    }

    const summary = await replaceSquares(dataSource, generateSquares(3_000, 8));
    const [row] = await readBoardRow();

    expect(row?.count).toBe(3_000);
    expect(row?.min_x).toBeCloseTo(minX, 2);
    expect(row?.max_x).toBeCloseTo(maxX, 2);
    expect(row?.max_y).toBeLessThanOrEqual(boardSide(3_000) + MAX_SIZE);
    expect(summary?.version).toBe(row?.version);
    expect(summary?.count).toBe(3_000);
    expect(summary?.bounds.minX).toBe(minX);
    expect(summary?.bounds.maxX).toBe(maxX);
  });

  it('gives each seed a new version', async () => {
    const first = await replaceSquares(dataSource, generateSquares(10, 1));
    const second = await replaceSquares(dataSource, generateSquares(10, 1));

    expect(second?.version).toBeGreaterThan(first?.version ?? Infinity);
  });

  it('writes no row for an empty board, and empties the chunks and the preview', async () => {
    await replaceSquares(dataSource, generateSquares(10, 1));

    expect(await replaceSquares(dataSource, generateSquares(0, 1))).toBeNull();
    expect(await readBoardRow()).toEqual([]);
    expect(await countOf('SELECT count(*)::integer AS count FROM public.board_preview')).toBe(0);
    expect(await countOf('SELECT count(*)::integer AS count FROM public.board_chunk')).toBe(0);
  });

  it('rebuilds the cell index', async () => {
    await replaceSquares(dataSource, generateSquares(10, 1));

    expect(
      await countOf(
        `SELECT count(*)::integer AS count FROM pg_indexes WHERE indexname = 'square_cell_idx'`,
      ),
    ).toBe(1);
  });

  it('leaves the previous board as it was when a square is refused', async () => {
    await replaceSquares(dataSource, generateSquares(500, 3));
    const before = await readBoardRow();
    const broken = generateSquares(100, 4);
    // A size of 0 breaks the table's CHECK
    broken.size[99] = 0;

    await expect(replaceSquares(dataSource, broken)).rejects.toThrow(/square_size_check/);
    expect(await readBoard()).toHaveLength(500);
    expect(await readBoardRow()).toEqual(before);
  });
});

describe('replaceSquares, the baked board', () => {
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

  it('stores every square in the gzipped chunk of its origin, in id order', async () => {
    // 100 000 squares: a board 18 974 units a side, 2 × 2 chunks
    const squares = generateSquares(100_000, 5);

    const summary = await replaceSquares(dataSource, squares);
    const chunks = await readChunks();

    expect(chunks.map(({ cx, cy }) => [cx, cy])).toEqual([
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ]);
    expect(chunks.reduce((sum, chunk) => sum + chunk.count, 0)).toBe(100_000);
    expect(summary?.chunks).toBe(4);

    for (const { cx, cy, count, bytes } of chunks) {
      const chunk = decodeChunk(new Uint8Array(gunzipSync(bytes)).buffer);
      const expected = sortIntoChunks(squares).find((c) => c.cx === cx && c.cy === cy);

      expect([chunk.cx, chunk.cy, chunk.count]).toEqual([cx, cy, count]);
      expect(chunkSquares(chunk).color).toEqual(
        Uint32Array.from(expected?.indices ?? [], (i) => squares.color[i] ?? 0),
      );
    }
  });

  it('stores one PNG preview atlas, a 256-pixel tile a chunk and its overhang', async () => {
    const summary = await replaceSquares(dataSource, generateSquares(100_000, 5));

    const [preview, ...others] = await readPreview();
    const image = PNG.sync.read(preview?.png ?? Buffer.alloc(0));

    expect(others).toEqual([]);
    // Chunks (0..1, 0..1) and the neighbours right and below their squares may overhang
    expect(preview).toMatchObject({ cx: 0, cy: 0, columns: 3, rows: 3 });
    expect([image.width, image.height]).toEqual([3 * 256, 3 * 256]);
    expect(summary?.preview).toEqual({ cx: 0, cy: 0, columns: 3, rows: 3 });
    expect(summary?.previewBytes).toBe(preview?.png.length);
  });

  it('bakes identical chunks and preview for the same count and seed (criterion 7)', async () => {
    await replaceSquares(dataSource, generateSquares(20_000, 9));
    const chunks = await readChunks();
    const preview = await readPreview();

    await replaceSquares(dataSource, generateSquares(20_000, 9));

    expect(await readChunks()).toEqual(chunks);
    expect(await readPreview()).toEqual(preview);
  });
});

describe('readBoardSince', () => {
  it('keeps the description it was given while the version is the board’s', async () => {
    await replaceSquares(dataSource, generateSquares(1_000, 2));
    const known = await readBoardSince(dataSource, null);

    expect(known?.count).toBe(1_000);
    expect(await readBoardSince(dataSource, known)).toBe(known);
  });

  it('reads the description again once a seed wrote a new version, or emptied the board', async () => {
    await replaceSquares(dataSource, generateSquares(1_000, 2));
    const known = await readBoardSince(dataSource, null);
    const summary = await replaceSquares(dataSource, generateSquares(2_000, 2));

    const read = await readBoardSince(dataSource, known);

    expect(read?.version).toBe(summary?.version);
    expect(read?.count).toBe(2_000);

    await replaceSquares(dataSource, generateSquares(0, 2));

    expect(await readBoardSince(dataSource, read)).toBeNull();
  });
});

describe('AssetCache', () => {
  // 100 000 squares: chunks (0..1, 0..1)
  const SQUARES = generateSquares(100_000, 6);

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
    const board = await replaceSquares(dataSource, SQUARES);
    const version = board?.version ?? 0;
    const stored = await storedChunk(1, 0);
    const cache = new AssetCache(dataSource);
    const query = vi.spyOn(dataSource, 'query');

    const first = await cache.chunk(version, 1, 0);
    // The version, then the bytes
    expect(query).toHaveBeenCalledTimes(2);
    const again = await cache.chunk(version, 1, 0);

    expect(first).toEqual(stored);
    expect(again).toBe(first);
    // The version only
    expect(query).toHaveBeenCalledTimes(3);
    query.mockRestore();
  });

  it('answers undefined for another version, null for a chunk that does not exist', async () => {
    const board = await replaceSquares(dataSource, SQUARES);
    const version = board?.version ?? 0;
    const cache = new AssetCache(dataSource);

    expect(await cache.chunk(version - 1, 0, 0)).toBeUndefined();
    expect(await cache.chunk(version, 50, 50)).toBeNull();
  });

  it('answers the new version’s chunks once a seed replaced the board, the old one’s no more', async () => {
    const before = await replaceSquares(dataSource, SQUARES);
    const cache = new AssetCache(dataSource);
    await cache.chunk(before?.version ?? 0, 0, 0);
    const after = await replaceSquares(dataSource, generateSquares(100_000, 7));

    expect(await cache.chunk(before?.version ?? 0, 0, 0)).toBeUndefined();
    expect(await cache.chunk(after?.version ?? 0, 0, 0)).toEqual(await storedChunk(0, 0));
  });

  it('keeps the preview atlas as well, apart from the chunks', async () => {
    const board = await replaceSquares(dataSource, SQUARES);
    const version = board?.version ?? 0;
    const [stored] = z
      .array(z.object({ png: z.instanceof(Buffer) }))
      .parse(await dataSource.query('SELECT png FROM public.board_preview'));
    const cache = new AssetCache(dataSource);
    await cache.chunk(version, 0, 0);
    const query = vi.spyOn(dataSource, 'query');

    const first = await cache.preview(version);
    const again = await cache.preview(version);

    expect(first).toEqual(stored?.png);
    expect(again).toBe(first);
    // The version and the atlas, then the version only
    expect(query).toHaveBeenCalledTimes(3);
    expect(await cache.preview(version - 1)).toBeUndefined();
    query.mockRestore();
  });
});
