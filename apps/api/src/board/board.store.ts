// The board in PostgreSQL (docs/specs/engine-optimisation.md): its squares (public.square, one row
// a square), written by the seed with what it bakes (public.board_chunk, public.board_preview)
// and the board's description (public.board) last; read back by the routes, a chunk or the
// preview only for the board's current version.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Squares } from '@applied/contracts/board';
import type { PoolClient } from 'pg';
import { from as copyFrom } from 'pg-copy-streams';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { bakeBoard } from './board.bake.js';

// How many squares one piece of COPY's text holds
const COPY_BATCH = 50_000;

// The answers of the reads, checked rather than trusted
const versionRows = z.array(z.object({ version: z.coerce.number() })).length(1);

// The board's version: none for an empty board
const currentVersionRows = z.array(z.object({ version: z.coerce.number() })).max(1);

const boardRows = z
  .array(
    z.object({
      version: z.coerce.number(),
      count: z.number(),
      min_x: z.number(),
      min_y: z.number(),
      max_x: z.number(),
      max_y: z.number(),
    }),
  )
  .max(1);

const chunkListRows = z.array(z.object({ cx: z.number(), cy: z.number(), count: z.number() }));

// The preview of a board of squares: there is one, exactly
const previewRows = z.tuple([
  z.object({ cx: z.number(), cy: z.number(), columns: z.number(), rows: z.number() }),
]);

// A stored asset of the version asked: no row when the version is not the current one, a row
// whose bytes are null when the version is current but the asset does not exist
const assetRows = z.array(z.object({ bytes: z.instanceof(Buffer).nullable() })).max(1);

/**
 * BoardDescription
 *
 * Usage:  the body of GET /v1/board for a board with squares: what the page needs first.
 * Fields: version, count, bounds; chunks: the non-empty chunks, row by row, with their counts;
 * preview: the atlas's place, the chunk at its top-left and its size in chunks
 */
export interface BoardDescription {
  version: number;
  count: number;
  bounds: Bounds;
  chunks: { cx: number; cy: number; count: number }[];
  preview: PreviewPlace;
}

/**
 * PreviewPlace
 *
 * Usage:  where the preview atlas lies: chunk (cx, cy)'s tile at its top-left, columns × rows
 * tiles, one a chunk.
 */
export interface PreviewPlace {
  cx: number;
  cy: number;
  columns: number;
  rows: number;
}

/**
 * readBoard
 *
 * Args:    dataSource: the open pool
 * Returns: the board's description, or null when the board is empty
 * Purpose: GET /v1/board; one REPEATABLE READ transaction, so the chunks are those of the version
 * even while a seed replaces the board
 */
export async function readBoard(dataSource: DataSource): Promise<BoardDescription | null> {
  return dataSource.transaction('REPEATABLE READ', async (manager) => {
    const [board] = boardRows.parse(
      await manager.query('SELECT version, count, min_x, min_y, max_x, max_y FROM public.board'),
    );

    if (!board) {
      return null;
    }

    const chunks = chunkListRows.parse(
      await manager.query('SELECT cx, cy, count FROM public.board_chunk ORDER BY cy, cx'),
    );
    const [preview] = previewRows.parse(
      await manager.query('SELECT cx, cy, columns, rows FROM public.board_preview'),
    );

    return {
      version: board.version,
      count: board.count,
      bounds: { minX: board.min_x, minY: board.min_y, maxX: board.max_x, maxY: board.max_y },
      chunks,
      preview,
    };
  });
}

/**
 * readBoardSince
 *
 * Args:    dataSource: the open pool; known: the description last read, if any
 * Returns: the board's description, or null when the board is empty: `known` itself while it is
 * still the board's version
 * Purpose: GET /v1/board, on the critical path of the page: one query for the version (a
 * sequence's, so a version never names two boards) rather than readBoard's transaction, which
 * is read only when a seed wrote a new version
 */
export async function readBoardSince(
  dataSource: DataSource,
  known: BoardDescription | null,
): Promise<BoardDescription | null> {
  const version = await readVersion(dataSource);

  if (version === null) {
    return null;
  }

  return version === known?.version ? known : readBoard(dataSource);
}

// The board's version, null for an empty board: one query
async function readVersion(dataSource: DataSource): Promise<number | null> {
  const [board] = currentVersionRows.parse(
    await dataSource.query('SELECT version FROM public.board'),
  );

  return board ? board.version : null;
}

/**
 * AssetCache
 *
 * Usage:  `chunk(version, cx, cy)` and `preview(version)` answer as readChunk and readPreview do,
 *         the current version's assets kept in memory once read: their routes then cost one
 *         query (the version, so an old one still answers 404) rather than reading the bytes
 *         again. An asset never changes within a version; the cache holds the current version's
 *         only (about 9 MB for a million squares: 8 of chunks, under 1 of atlas), emptied when a
 *         seed writes a new one. An asset that does not exist is not kept: asking for any chunk
 *         place costs nothing in memory.
 */
export class AssetCache {
  private version: number | null = null;
  private readonly assets = new Map<string, Buffer>();

  constructor(private readonly dataSource: DataSource) {}

  chunk(version: number, cx: number, cy: number): Promise<Buffer | null | undefined> {
    return this.read(version, `chunk ${String(cx)},${String(cy)}`, () =>
      readChunk(this.dataSource, version, cx, cy),
    );
  }

  preview(version: number): Promise<Buffer | null | undefined> {
    return this.read(version, 'preview', () => readPreview(this.dataSource, version));
  }

  // The asset under key, of the version asked: kept, or read by load and kept
  private async read(
    version: number,
    key: string,
    load: () => Promise<Buffer | null | undefined>,
  ): Promise<Buffer | null | undefined> {
    const current = await readVersion(this.dataSource);

    if (current !== version) {
      return undefined;
    }

    if (this.version !== current) {
      this.assets.clear();
      this.version = current;
    }

    const kept = this.assets.get(key);

    if (kept) {
      return kept;
    }

    const bytes = await load();

    // Not kept when a seed came in between: the cache may hold a newer version's by now
    if (bytes && this.version === version) {
      this.assets.set(key, bytes);
    }

    return bytes;
  }
}

/**
 * readChunk
 *
 * Args:    dataSource: the open pool; version: the board's version asked; cx, cy: the chunk
 * Returns: its stored bytes (gzipped), null when the version is current but has no such chunk,
 * undefined when the version is not the current one
 */
async function readChunk(
  dataSource: DataSource,
  version: number,
  cx: number,
  cy: number,
): Promise<Buffer | null | undefined> {
  return readAsset(
    dataSource,
    `SELECT chunk.bytes FROM public.board
     LEFT JOIN public.board_chunk AS chunk ON chunk.cx = $2 AND chunk.cy = $3
     WHERE board.version = $1`,
    [version, cx, cy],
  );
}

/**
 * readPreview
 *
 * Args:    dataSource: the open pool; version: the board's version asked
 * Returns: its preview atlas as PNG, undefined when the version is not the current one (null only
 * if a board row stood without its preview, which the seed never leaves)
 */
async function readPreview(
  dataSource: DataSource,
  version: number,
): Promise<Buffer | null | undefined> {
  return readAsset(
    dataSource,
    `SELECT preview.png AS bytes FROM public.board
     LEFT JOIN public.board_preview AS preview ON true
     WHERE board.version = $1`,
    [version],
  );
}

// One asset of a version, read by a query of assetRows' shape
async function readAsset(
  dataSource: DataSource,
  sql: string,
  parameters: unknown[],
): Promise<Buffer | null | undefined> {
  const [row] = assetRows.parse(await dataSource.query(sql, parameters));

  return row ? row.bytes : undefined;
}

/**
 * Bounds
 *
 * Usage:  the squares' extents, in board units (a square spans x to x + size).
 */
export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * BoardSummary
 *
 * Usage:  the board a seed wrote, as its `board` row holds it, and what was baked.
 */
export interface BoardSummary {
  version: number;
  count: number;
  bounds: Bounds;
  chunks: number;
  chunkBytes: number;
  preview: PreviewPlace;
  previewBytes: number;
}

/**
 * SeedReport
 *
 * Usage:  what replaceSquares tells while it works: a step done and its time, in ms.
 */
export interface SeedReport {
  step?: (name: string, ms: number) => void;
}

/**
 * replaceSquares
 *
 * Args:
 *   - dataSource: the open pool
 *   - squares:    the new board, in id order (1 000 000 squares at most: 16 MB)
 *   - report:     optional, told the time of each step
 *
 * Returns: the new board's summary, or null for an empty board (no `board` row)
 * Purpose: `pnpm seed`, in one transaction, so a failure leaves the previous board untouched:
 * the squares, chunks, preview and board emptied, the cell index dropped, the squares streamed in
 * by COPY (ids in their order from 1), the index rebuilt, the board baked (chunks and preview
 * atlas), then the `board` row written last
 */
export async function replaceSquares(
  dataSource: DataSource,
  squares: Squares,
  report: SeedReport = {},
): Promise<BoardSummary | null> {
  const runner = dataSource.createQueryRunner();
  const client = (await runner.connect()) as PoolClient;
  let started = performance.now();
  const step = (name: string): void => {
    const now = performance.now();
    report.step?.(name, now - started);
    started = now;
  };

  try {
    await client.query('BEGIN');
    await client.query(
      'TRUNCATE public.square, public.board_chunk, public.board_preview, public.board RESTART IDENTITY',
    );
    // Rebuilt once at the end rather than updated row by row
    await client.query('DROP INDEX public.square_cell_idx');
    step('emptied');
    await pipeline(
      Readable.from(copyRows(squares)),
      client.query(copyFrom('COPY public.square (x, y, size, color) FROM STDIN')),
    );
    step('squares copied');
    // As the migration 20261207150000_create_board_tiles.sql defines it
    await client.query('CREATE INDEX square_cell_idx ON public.square (cell_y, cell_x, id)');
    step('cell index built');

    if (squares.x.length === 0) {
      await client.query('COMMIT');
      return null;
    }

    const { chunks, preview } = bakeBoard(squares);

    if (!preview) {
      throw new Error('A board of squares baked no preview.');
    }

    step('baked');

    for (const chunk of chunks) {
      await client.query(
        'INSERT INTO public.board_chunk (cx, cy, count, bytes) VALUES ($1, $2, $3, $4)',
        [chunk.cx, chunk.cy, chunk.count, chunk.bytes],
      );
    }

    await client.query(
      'INSERT INTO public.board_preview (cx, cy, columns, rows, png) VALUES ($1, $2, $3, $4, $5)',
      [preview.cx, preview.cy, preview.columns, preview.rows, preview.png],
    );

    const bounds = boundsOf(squares);
    const version = await writeBoard(client, squares.x.length, bounds);
    await client.query('COMMIT');
    step('stored');

    return {
      version,
      count: squares.x.length,
      bounds,
      chunks: chunks.length,
      chunkBytes: chunks.reduce((sum, chunk) => sum + chunk.bytes.length, 0),
      preview: { cx: preview.cx, cy: preview.cy, columns: preview.columns, rows: preview.rows },
      previewBytes: preview.png.length,
    };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await runner.release();
  }
}

// The rows of COPY's text format, COPY_BATCH squares a chunk of text
function* copyRows(squares: Squares): Generator<string> {
  for (let start = 0; start < squares.x.length; start += COPY_BATCH) {
    const lines: string[] = [];

    for (let i = start; i < Math.min(start + COPY_BATCH, squares.x.length); i++) {
      // A float32 printed as its shortest double reads back as the same real
      lines.push(
        `${String(squares.x[i])}\t${String(squares.y[i])}\t${String(squares.size[i])}\t${String(squares.color[i])}\n`,
      );
    }

    yield lines.join('');
  }
}

// The squares' extents
function boundsOf(squares: Squares): Bounds {
  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  squares.x.forEach((x, i) => {
    const y = squares.y[i] ?? 0;
    const size = squares.size[i] ?? 0;
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x + size);
    bounds.maxY = Math.max(bounds.maxY, y + size);
  });

  return bounds;
}

/**
 * writeBoard
 *
 * Args:    client: in the seed's transaction; count, bounds: the board
 * Returns: the version of the `board` row written, given by the sequence
 */
async function writeBoard(client: PoolClient, count: number, bounds: Bounds): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO public.board (count, min_x, min_y, max_x, max_y)
     VALUES ($1, $2, $3, $4, $5) RETURNING version`,
    [count, bounds.minX, bounds.minY, bounds.maxX, bounds.maxY],
  );
  const [row] = versionRows.parse(rows);

  return row?.version ?? 0;
}
