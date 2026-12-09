// The board in PostgreSQL (docs/specs/engine-optimisation.md, docs/specs/brick.md): its bricks
// (public.brick, one row a brick), written by the seed with what it bakes (public.board_chunk, public.board_preview)
// and the board's description (public.board) last; read back by the routes, a chunk or the
// preview only for the board's current version.
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ArrowFields } from '@applied/contracts/arrow';
import { allocateBricks, type Bricks } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { DEFAULT_TITLE } from '@applied/contracts/title';
import type { PoolClient } from 'pg';
import { from as copyFrom } from 'pg-copy-streams';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import {
  ARROWS_SNAPSHOT_SQL,
  readArrows,
  type ArrowsPlace,
  type LiveArrow,
} from './board.arrows.js';
import { writeSeedArrows } from './board.arrows.js';
import { bakeBoard } from './board.bake.js';

// How many bricks one piece of COPY's text holds
const COPY_BATCH = 50_000;

// The answers of the reads, checked rather than trusted
const versionRows = z.array(z.object({ version: z.coerce.number() })).length(1);

// The board's state: none for an empty board
const stateRows = z
  .array(
    z.object({
      version: z.coerce.number(),
      baked: z.coerce.number(),
      seq: z.coerce.number(),
      preview_rev: z.coerce.number(),
      title_rev: z.number(),
    }),
  )
  .max(1);

const boardRows = z
  .array(
    z.object({
      version: z.coerce.number(),
      baked: z.coerce.number(),
      seq: z.coerce.number(),
      count: z.number(),
      min_x: z.number(),
      min_y: z.number(),
      max_x: z.number(),
      max_y: z.number(),
      title: z.string(),
      title_rev: z.number(),
    }),
  )
  .max(1);

// The title of the board a seed replaces
const titleRows = z.array(z.object({ title: z.string() })).max(1);

const chunkListRows = z.array(
  z.object({ cx: z.number(), cy: z.number(), count: z.number(), rev: z.coerce.number() }),
);

// The preview of a board of bricks: there is one, exactly
const previewRows = z.tuple([
  z.object({
    cx: z.number(),
    cy: z.number(),
    columns: z.number(),
    rows: z.number(),
    rev: z.coerce.number(),
  }),
]);

// The changes after the last bake, each brick's last
const liveRows = z.array(
  z.object({
    brick_id: z.coerce.number(),
    seq: z.coerce.number(),
    op: z.number(),
    x: z.number().nullable(),
    y: z.number().nullable(),
    width: z.number().nullable(),
    height: z.number().nullable(),
    fill: z.number().nullable(),
    border: z.number().nullable(),
    dashed: z.boolean().nullable(),
    text: z.string().nullable(),
    text_size: z.number().nullable(),
  }),
);

// A stored asset of the version asked: no row when the version is not the current one, a row
// whose bytes are null when the version is current but the asset does not exist
const assetRows = z.array(z.object({ bytes: z.instanceof(Buffer).nullable() })).max(1);

/**
 * BoardDescription
 *
 * Usage:  the body of GET /v1/board: what the page needs first.
 * Fields: version; title, titleRev: the title and its revision; seq: the last change saved; baked: the last change in the chunks; count,
 * bounds (as of the last bake); chunks: the non-empty chunks, row by row, with their counts and
 * the last change baked into each; preview: the atlas's place, the chunk at its top-left, its
 * size in chunks and its last change; live: the changes after `baked`, each brick's last;
 * arrows: the arrows snapshot's revision and count; liveArrows: the arrows' changes after
 * `baked`, each arrow's last (docs/specs/arrows.md)
 */
export interface BoardDescription {
  version: number;
  title: string;
  titleRev: number;
  seq: number;
  baked: number;
  count: number;
  bounds: Bounds;
  chunks: { cx: number; cy: number; count: number; rev: number }[];
  preview: PreviewPlace & { rev: number };
  live: LiveChange[];
  arrows: ArrowsPlace;
  liveArrows: LiveArrow[];
}

/**
 * LiveChange
 *
 * Usage:  a brick changed after the last bake: its id, the number of its last change, and its
 * state since (null once deleted).
 */
export interface LiveChange {
  id: number;
  seq: number;
  brick: BrickFields | null;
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
 * BoardState
 *
 * Usage:  what changes the description: the version, the last change saved, the last baked and
 * the preview's, the title's revision; `tag` names them together (the description's ETag).
 */
export interface BoardState {
  version: number;
  seq: number;
  baked: number;
  previewRev: number;
  titleRev: number;
  tag: string;
}

// The board's state, its changes counted from the log: the last saved, or the last baked once
// the log is emptied
const STATE_SQL = `SELECT board.version, board.baked,
    GREATEST(board.baked, (SELECT max(seq) FROM public.brick_change), (SELECT max(seq) FROM public.arrow_change)) AS seq,
    (SELECT rev FROM public.board_preview) AS preview_rev, board.title_rev
  FROM public.board`;

/**
 * readBoard
 *
 * Args:    dataSource: the open pool
 * Returns: the board's description, or null when there is no board
 * Purpose: GET /v1/board; one REPEATABLE READ transaction, so the chunks are those of the version
 * even while a seed replaces the board
 */
export async function readBoard(dataSource: DataSource): Promise<BoardDescription | null> {
  return dataSource.transaction('REPEATABLE READ', async (manager) => {
    const [board] = boardRows.parse(
      await manager.query(
        `SELECT version, baked, GREATEST(board.baked, (SELECT max(seq) FROM public.brick_change), (SELECT max(seq) FROM public.arrow_change)) AS seq,
           count, min_x, min_y, max_x, max_y, title, title_rev
         FROM public.board`,
      ),
    );

    if (!board) {
      return null;
    }

    const chunks = chunkListRows.parse(
      await manager.query('SELECT cx, cy, count, rev FROM public.board_chunk ORDER BY cy, cx'),
    );
    const [preview] = previewRows.parse(
      await manager.query('SELECT cx, cy, columns, rows, rev FROM public.board_preview'),
    );
    const live = liveRows.parse(
      await manager.query(
        `SELECT DISTINCT ON (brick_id) brick_id, seq, op, x, y, width, height, fill, border,
           dashed, text, text_size
         FROM public.brick_change WHERE seq > $1 ORDER BY brick_id, seq DESC`,
        [board.baked],
      ),
    );

    const arrows = await readArrows(
      (sql, parameters) => manager.query(sql, parameters),
      board.baked,
    );

    return {
      version: board.version,
      title: board.title,
      titleRev: board.title_rev,
      seq: board.seq,
      baked: board.baked,
      count: board.count,
      bounds: { minX: board.min_x, minY: board.min_y, maxX: board.max_x, maxY: board.max_y },
      chunks,
      preview,
      live: live.map(liveChange),
      ...arrows,
    };
  });
}

// A row of the log as a live change
function liveChange(row: z.infer<typeof liveRows>[number]): LiveChange {
  const { brick_id: id, seq, op, x, y, width, height, fill, border, dashed, text } = row;

  if (
    op === 1 ||
    x === null ||
    y === null ||
    width === null ||
    height === null ||
    fill === null ||
    border === null ||
    dashed === null ||
    text === null ||
    row.text_size === null
  ) {
    return { id, seq, brick: null };
  }

  return {
    id,
    seq,
    brick: { x, y, width, height, fill, border, dashed, text, textSize: row.text_size },
  };
}

/**
 * KnownBoard
 *
 * Usage:  a description and the state it was read at.
 */
export interface KnownBoard {
  state: BoardState;
  description: BoardDescription;
}

/**
 * readBoardSince
 *
 * Args:    dataSource: the open pool; known: the description last read, if any
 * Returns: the board's description and state, or null when the board is empty: `known` itself
 * while the state is unchanged
 * Purpose: GET /v1/board, on the critical path of the page and asked every 2 s by every open
 * page: one query for the state (the version a sequence's, so it never names two boards, and the
 * changes numbered in commit order) rather than readBoard's transaction, read only when it changed
 */
export async function readBoardSince(
  dataSource: DataSource,
  known: KnownBoard | null,
): Promise<KnownBoard | null> {
  const state = await readState(dataSource);

  if (state === null) {
    return null;
  }

  if (state.tag === known?.state.tag) {
    return known;
  }

  const description = await readBoard(dataSource);

  if (!description) {
    return null;
  }

  // The state of the description read, which may be newer than the one asked
  const stateRead = stateOf(
    description.version,
    description.seq,
    description.baked,
    description.preview.rev,
    description.titleRev,
  );

  return { state: stateRead, description };
}

/**
 * readState
 *
 * Args:    dataSource: the open pool
 * Returns: the board's state, null for an empty board: one query
 */
export async function readState(dataSource: DataSource): Promise<BoardState | null> {
  const [board] = stateRows.parse(await dataSource.query(STATE_SQL));

  return board
    ? stateOf(board.version, board.seq, board.baked, board.preview_rev, board.title_rev)
    : null;
}

function stateOf(
  version: number,
  seq: number,
  baked: number,
  previewRev: number,
  titleRev: number,
): BoardState {
  return {
    version,
    seq,
    baked,
    previewRev,
    titleRev,
    tag: [version, seq, baked, previewRev, titleRev].map(String).join('.'),
  };
}

/**
 * writeTitle
 *
 * Args:    dataSource: the open pool; title: the title, checked (parseTitle)
 * Returns: the title written, its revision counted; null when there is no board
 */
export async function writeTitle(dataSource: DataSource, title: string): Promise<string | null> {
  const rows = titleRows.parse(
    await dataSource.query(
      // A SELECT around it: TypeORM answers an UPDATE with its count beside its rows
      `WITH written AS (
         UPDATE public.board SET title = $1, title_rev = title_rev + 1 RETURNING title
       )
       SELECT title FROM written`,
      [title],
    ),
  );

  return rows[0]?.title ?? null;
}

/**
 * ensureBoard
 *
 * Args:    dataSource: the open pool, migrated
 * Returns: once the database holds a board: an empty one written when it held none
 * Purpose: the API always has a board (docs/specs/interface-shell.md, Key functionality 8)
 */
export async function ensureBoard(dataSource: DataSource): Promise<void> {
  if ((await readState(dataSource)) === null) {
    await replaceBricks(dataSource, allocateBricks(0));
  }
}

/**
 * AssetCache
 *
 * Usage:  `chunk(version, cx, cy, rev)` and `preview(version, rev)` answer as readChunk and
 *         readPreview do, the current assets kept in memory once read: their routes then cost
 *         one query (the state, so an old version or revision still answers 404) rather than
 *         reading the bytes again. An asset never changes within a revision; the cache holds
 *         each chunk's and the preview's current revision only (some megabytes for a million
 *         bricks), emptied when a seed writes a new version. An asset that does not exist is
 *         not kept: asking for any chunk place costs nothing in memory.
 */
export class AssetCache {
  private version: number | null = null;
  private readonly assets = new Map<string, { rev: number; bytes: Buffer }>();

  constructor(private readonly dataSource: DataSource) {}

  chunk(version: number, cx: number, cy: number, rev: number): Promise<Buffer | null | undefined> {
    return this.read(version, `chunk ${String(cx)},${String(cy)}`, rev, () =>
      readChunk(this.dataSource, version, cx, cy, rev),
    );
  }

  preview(version: number, rev: number): Promise<Buffer | null | undefined> {
    return this.read(version, 'preview', rev, () => readPreview(this.dataSource, version, rev));
  }

  arrows(version: number, rev: number): Promise<Buffer | null | undefined> {
    return this.read(version, 'arrows', rev, () =>
      readAsset(this.dataSource, ARROWS_SNAPSHOT_SQL, [version, rev]),
    );
  }

  // The asset under key, of the version and revision asked: kept, or read by load and kept
  private async read(
    version: number,
    key: string,
    rev: number,
    load: () => Promise<Buffer | null | undefined>,
  ): Promise<Buffer | null | undefined> {
    const current = (await readState(this.dataSource))?.version ?? null;

    if (current !== version) {
      return undefined;
    }

    if (this.version !== current) {
      this.assets.clear();
      this.version = current;
    }

    const kept = this.assets.get(key);

    if (kept?.rev === rev) {
      return kept.bytes;
    }

    const bytes = await load();

    // Not kept when a seed came in between (the cache may hold a newer version's by now), nor
    // over a newer revision
    if (bytes && this.version === version && (kept === undefined || kept.rev < rev)) {
      this.assets.set(key, { rev, bytes });
    }

    return bytes;
  }
}

/**
 * readChunk
 *
 * Args:    dataSource: the open pool; version: the board's version asked; cx, cy: the chunk;
 *          rev: its revision asked
 * Returns: its stored bytes (gzipped), null when the version is current but the chunk has no such
 * revision, undefined when the version is not the current one
 */
async function readChunk(
  dataSource: DataSource,
  version: number,
  cx: number,
  cy: number,
  rev: number,
): Promise<Buffer | null | undefined> {
  return readAsset(
    dataSource,
    `SELECT chunk.bytes FROM public.board
     LEFT JOIN public.board_chunk AS chunk ON chunk.cx = $2 AND chunk.cy = $3 AND chunk.rev = $4
     WHERE board.version = $1`,
    [version, cx, cy, rev],
  );
}

/**
 * readPreview
 *
 * Args:    dataSource: the open pool; version: the board's version asked; rev: its revision
 * Returns: its preview atlas as PNG, null when the version is current but the preview has
 * another revision, undefined when the version is not the current one
 */
async function readPreview(
  dataSource: DataSource,
  version: number,
  rev: number,
): Promise<Buffer | null | undefined> {
  return readAsset(
    dataSource,
    `SELECT preview.png AS bytes FROM public.board
     LEFT JOIN public.board_preview AS preview ON preview.rev = $2
     WHERE board.version = $1`,
    [version, rev],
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
 * Usage:  the bricks' extents, in board units (a brick spans x to x + width, y to y + height).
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
 * SeedOptions
 *
 * Usage:  what replaceBricks writes besides the bricks, and what it tells while it works.
 */
export interface SeedOptions {
  /** The board's arrows, their ends' bricks by id; none when missing. */
  arrows?: readonly ArrowFields[];
  /** Told each step done and its time, in ms. */
  step?: (name: string, ms: number) => void;
}

/**
 * replaceBricks
 *
 * Args:
 *   - dataSource: the open pool
 *   - bricks:     the new board, in id order (1 000 000 bricks at most)
 *   - options:    optional: the board's arrows; told the time of each step
 *
 * Returns: the new board's summary (for no brick, an empty board: no chunk, bounds 0, a preview
 * of the background)
 * Purpose: `pnpm seed`, in one transaction, so a failure leaves the previous board untouched:
 * the title kept, the bricks, chunks, preview and board emptied, the cell index dropped, the bricks streamed in
 * by COPY (ids in their order from 1), the index rebuilt, the board baked (chunks and preview
 * atlas), then the `board` row written last
 */
export async function replaceBricks(
  dataSource: DataSource,
  bricks: Bricks,
  options: SeedOptions = {},
): Promise<BoardSummary> {
  const runner = dataSource.createQueryRunner();
  const client = (await runner.connect()) as PoolClient;
  let started = performance.now();
  const step = (name: string): void => {
    const now = performance.now();
    options.step?.(name, now - started);
    started = now;
  };

  try {
    await client.query('BEGIN');
    const [kept] = titleRows.parse(
      (await client.query('SELECT title FROM public.board FOR UPDATE')).rows,
    );
    await client.query(
      'TRUNCATE public.brick, public.brick_change, public.arrow, public.arrow_change, public.board_arrows, public.board_chunk, public.board_preview, public.board_preview_dirty, public.board RESTART IDENTITY',
    );
    // Rebuilt once at the end rather than updated row by row
    await client.query('DROP INDEX public.brick_cell_idx');
    step('emptied');
    await pipeline(
      Readable.from(copyRows(bricks)),
      client.query(
        copyFrom(
          'COPY public.brick (x, y, width, height, fill, border, dashed, text, text_size) FROM STDIN',
        ),
      ),
    );
    step('bricks copied');
    // As the migration 20261207200000_create_brick.sql defines it
    await client.query('CREATE INDEX brick_cell_idx ON public.brick (cell_y, cell_x, id)');
    step('cell index built');
    const { chunks, preview } = bakeBoard(bricks);

    if (!preview) {
      throw new Error('The bake gave no preview.');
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

    await writeSeedArrows(client, options.arrows ?? []);
    step('arrows stored');

    const bounds = boundsOf(bricks);
    const version = await writeBoard(client, bricks.x.length, bounds, kept?.title);
    await client.query('COMMIT');
    step('stored');

    return {
      version,
      count: bricks.x.length,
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

// The rows of COPY's text format, COPY_BATCH bricks a chunk of text
function* copyRows(bricks: Bricks): Generator<string> {
  for (let start = 0; start < bricks.x.length; start += COPY_BATCH) {
    const lines: string[] = [];

    for (let i = start; i < Math.min(start + COPY_BATCH, bricks.x.length); i++) {
      // A float32 printed as its shortest double reads back as the same real
      lines.push(
        `${[
          bricks.x[i],
          bricks.y[i],
          bricks.width[i],
          bricks.height[i],
          bricks.fill[i],
          bricks.border[i],
          bricks.dashed[i] ? 't' : 'f',
          copyText(bricks.text[i] ?? ''),
          bricks.textSize[i],
        ].join('\t')}\n`,
      );
    }

    yield lines.join('');
  }
}

// The escapes of COPY's text format
const COPY_ESCAPES: Record<string, string> = {
  '\\': '\\\\',
  '\t': '\\t',
  '\n': '\\n',
  '\r': '\\r',
};

/**
 * copyText
 *
 * Args:    text: a brick's text
 * Returns: it as a field of COPY's text format: the backslash, tab, newline and carriage return
 * escaped, so a text holding them reads back as it was
 */
export function copyText(text: string): string {
  return text.replace(/[\\\t\n\r]/gu, (character) => COPY_ESCAPES[character] ?? character);
}

// The bricks' extents; all 0 for no brick
function boundsOf(bricks: Bricks): Bounds {
  if (bricks.x.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  bricks.x.forEach((x, i) => {
    const y = bricks.y[i] ?? 0;
    bounds.minX = Math.min(bounds.minX, x);
    bounds.minY = Math.min(bounds.minY, y);
    bounds.maxX = Math.max(bounds.maxX, x + (bricks.width[i] ?? 0));
    bounds.maxY = Math.max(bounds.maxY, y + (bricks.height[i] ?? 0));
  });

  return bounds;
}

/**
 * writeBoard
 *
 * Args:    client: in the seed's transaction; count, bounds: the board; title: the board's, the
 *          default when none
 * Returns: the version of the `board` row written, given by the sequence
 */
async function writeBoard(
  client: PoolClient,
  count: number,
  bounds: Bounds,
  title = DEFAULT_TITLE,
): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO public.board (count, min_x, min_y, max_x, max_y, title)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING version`,
    [count, bounds.minX, bounds.minY, bounds.maxX, bounds.maxY, title],
  );
  const [row] = versionRows.parse(rows);

  return row?.version ?? 0;
}
