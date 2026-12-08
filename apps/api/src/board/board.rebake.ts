// Baking the changes again (docs/specs/live-layer.md, API): the chunks the changes after the last
// bake touched (the chunk each changed brick was in and the one it is in now), read back from
// public.brick and encoded as the seed encodes them, written with the number of the last change
// they hold; then, less often, the preview atlas: the tiles the changed bricks covered, before
// and after, painted again into it (the whole of it when there is no such record, or the board outgrew it), off the
// API's thread (board.preview.job.ts). One baker at a time, whatever
// the number of API processes (an advisory lock); each bake in one REPEATABLE READ transaction,
// so the chunks, the board's `baked` and the emptied log agree. The batches never wait for it:
// they only add to the log.
import { allocateBricks, type Bricks } from '@applied/contracts/brick';
import { CHUNK_CELLS, CHUNK_SIZE } from '@applied/contracts/chunk';
import type { PoolClient } from 'pg';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { bakeArrows } from './board.arrows.js';
import { bakeChunk, type BakedPreview } from './board.bake.js';
import { bakeOffThread, type PreviewBricks } from './board.preview.job.js';

// The advisory lock of the bakes ("brk" + 2)
const BAKE_LOCK = 0x62726b02;

const lockRows = z.tuple([z.object({ locked: z.boolean() })]);
const stateRows = z
  .array(
    z.object({
      version: z.coerce.number(),
      baked: z.coerce.number(),
      seq: z.coerce.number(),
      preview_rev: z.coerce.number().nullable(),
    }),
  )
  .max(1);
const placeRows = z.array(z.object({ cx: z.number(), cy: z.number() }));
const countRows = z.tuple([
  z.object({
    count: z.coerce.number(),
    min_x: z.number().nullable(),
    min_y: z.number().nullable(),
    max_x: z.number().nullable(),
    max_y: z.number().nullable(),
  }),
]);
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
const previewRows = z.tuple([
  z.object({
    cx: z.number(),
    cy: z.number(),
    columns: z.number(),
    rows: z.number(),
    png: z.instanceof(Buffer),
  }),
]);
const previewBrickRows = z.tuple([
  z.object({
    x: z.array(z.number()).nullable(),
    y: z.array(z.number()).nullable(),
    width: z.array(z.number()).nullable(),
    height: z.array(z.number()).nullable(),
    fill: z.array(z.number()).nullable(),
  }),
]);

/**
 * ChunksBaked
 *
 * Usage:  what bakeChanges did: the last change now in the chunks, and the chunks written again.
 */
export interface ChunksBaked {
  baked: number;
  chunks: number;
}

/**
 * bakeChanges
 *
 * Args:    dataSource: the open pool
 * Returns: the chunks baked again (none when nothing changed, or for an empty board); null when
 * another baker holds the lock
 * Purpose: each chunk touched rewritten with `rev`, the last change it holds (or deleted when no
 * brick is left in it), the board's count, bounds and `baked` updated, and the log emptied up to
 * it
 */
export async function bakeChanges(dataSource: DataSource): Promise<ChunksBaked | null> {
  return baking(dataSource, { baked: 0, chunks: 0 }, async (client, state) => {
    if (state.seq === state.baked) {
      return { baked: state.baked, chunks: 0 };
    }

    const { rows } = await client.query(
      `SELECT from_cx AS cx, from_cy AS cy FROM public.brick_change
         WHERE seq > $1 AND from_cx IS NOT NULL
       UNION
       SELECT floor(x / $2)::integer, floor(y / $2)::integer FROM public.brick_change
         WHERE seq > $1 AND op = 0`,
      [state.baked, CHUNK_SIZE],
    );
    const places = placeRows.parse(rows);

    for (const { cx, cy } of places) {
      await bakePlace(client, cx, cy, state.seq);
    }

    // The preview tiles to paint again, at the next bake of the preview: those of the chunks
    // each changed brick covered (from its top-left corner's to its bottom-right one's, as the
    // preview paints it), before and after (a change logged without the bottom-right corner it
    // had, before that column, takes the chunks right of and below its corner's)
    await client.query(
      `INSERT INTO public.board_preview_dirty (cx, cy)
       SELECT gx, gy FROM public.brick_change,
         generate_series(from_cx, coalesce(from_cx2, from_cx + 1)) AS gx,
         generate_series(from_cy, coalesce(from_cy2, from_cy + 1)) AS gy
        WHERE seq > $1 AND from_cx IS NOT NULL
       UNION
       SELECT gx, gy FROM public.brick_change,
         generate_series(floor(x::float8 / $2)::integer,
                         floor((x::float8 + width::float8) / $2)::integer) AS gx,
         generate_series(floor(y::float8 / $2)::integer,
                         floor((y::float8 + height::float8) / $2)::integer) AS gy
        WHERE seq > $1 AND op = 0
       ON CONFLICT DO NOTHING`,
      [state.baked, CHUNK_SIZE],
    );

    const [counted] = countRows.parse(
      (
        await client.query(
          `SELECT count(*) AS count, min(x) AS min_x, min(y) AS min_y,
             max(x + width) AS max_x, max(y + height) AS max_y
           FROM public.brick`,
        )
      ).rows,
    );

    // An empty board keeps the bounds it had
    await client.query(
      `UPDATE public.board SET baked = $1, count = $2,
         min_x = coalesce($3, min_x), min_y = coalesce($4, min_y),
         max_x = coalesce($5, max_x), max_y = coalesce($6, max_y)`,
      [state.seq, counted.count, counted.min_x, counted.min_y, counted.max_x, counted.max_y],
    );
    await client.query('DELETE FROM public.brick_change WHERE seq <= $1', [state.seq]);
    // The arrows' snapshot, when an arrow changed (docs/specs/arrows.md)
    await bakeArrows(client, state.baked, state.seq);

    return { baked: state.seq, chunks: places.length };
  });
}

/**
 * bakePreviewAgain
 *
 * Args:    dataSource: the open pool
 * Returns: whether the preview was baked again (it is not when it already holds the last bake,
 * or for a board without bricks); null when another baker holds the lock
 * Purpose: the preview atlas brought up to the chunks, its `rev` the board's `baked`: the tiles
 * recorded by the bakes since (public.board_preview_dirty) painted again into it; the whole atlas from every brick when none is recorded (a bake from
 * before that record) or the board grew out of it
 */
export async function bakePreviewAgain(dataSource: DataSource): Promise<boolean | null> {
  return baking(dataSource, false, async (client, state) => {
    if (state.previewRev === null || state.previewRev >= state.baked) {
      return false;
    }

    const dirty = placeRows.parse(
      (await client.query('SELECT cx, cy FROM public.board_preview_dirty')).rows,
    );
    const preview =
      (dirty.length > 0 ? await patchedPreview(client, dirty) : null) ??
      (await bakeOffThread({
        kind: 'whole',
        bricks: await previewBricks(
          client,
          'SELECT x, y, width, height, fill, id FROM public.brick',
          [],
        ),
      }));

    if (!preview) {
      return false;
    }

    await client.query(
      'UPDATE public.board_preview SET cx = $1, cy = $2, columns = $3, rows = $4, png = $5, rev = $6',
      [preview.cx, preview.cy, preview.columns, preview.rows, preview.png, state.baked],
    );
    await client.query('DELETE FROM public.board_preview_dirty');

    return true;
  });
}

// The atlas with the tiles of the chunks recorded painted again, from the bricks of their cells
// and of the cells left of and above them (a brick overhangs at most into the next cell); null
// when the board grew out of the atlas
async function patchedPreview(
  client: PoolClient,
  places: { cx: number; cy: number }[],
): Promise<BakedPreview | null> {
  const [stored] = previewRows.parse(
    (await client.query('SELECT cx, cy, columns, rows, png FROM public.board_preview')).rows,
  );
  const bricks = await previewBricks(
    client,
    `SELECT DISTINCT b.x, b.y, b.width, b.height, b.fill, b.id
       FROM unnest($1::integer[], $2::integer[]) AS c(cx, cy)
       JOIN public.brick b
         ON b.cell_x BETWEEN c.cx * $3 - 1 AND c.cx * $3 + $3 - 1
        AND b.cell_y BETWEEN c.cy * $3 - 1 AND c.cy * $3 + $3 - 1`,
    [places.map(({ cx }) => cx), places.map(({ cy }) => cy), CHUNK_CELLS],
  );

  return bakeOffThread({ kind: 'patch', preview: stored, bricks, places });
}

// The preview's columns of the bricks a query reads (x, y, width, height, fill, id), in id order:
// one row of arrays rather than a row a brick, a million bricks read in a fraction of the time
async function previewBricks(
  client: PoolClient,
  sql: string,
  params: unknown[],
): Promise<PreviewBricks> {
  const [columns] = previewBrickRows.parse(
    (
      await client.query(
        `SELECT array_agg(x ORDER BY id) AS x, array_agg(y ORDER BY id) AS y,
           array_agg(width ORDER BY id) AS width, array_agg(height ORDER BY id) AS height,
           array_agg(fill ORDER BY id) AS fill
         FROM (${sql}) AS bricks`,
        params,
      )
    ).rows,
  );

  return {
    x: Float32Array.from(columns.x ?? []),
    y: Float32Array.from(columns.y ?? []),
    width: Float32Array.from(columns.width ?? []),
    height: Float32Array.from(columns.height ?? []),
    fill: Uint8Array.from(columns.fill ?? []),
  };
}

// The board's state as a bake sees it
interface BakeState {
  version: number;
  baked: number;
  seq: number;
  previewRev: number | null;
}

// A bake: the lock taken (or null when another holds it), the state read, the work done, all in
// one REPEATABLE READ transaction; without a board, nothing is baked (`none`)
async function baking<T>(
  dataSource: DataSource,
  none: T,
  work: (client: PoolClient, state: BakeState) => Promise<T>,
): Promise<T | null> {
  const runner = dataSource.createQueryRunner();
  const client = (await runner.connect()) as PoolClient;

  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
    const [lock] = lockRows.parse(
      (await client.query('SELECT pg_try_advisory_xact_lock($1) AS locked', [BAKE_LOCK])).rows,
    );

    if (!lock.locked) {
      await client.query('ROLLBACK');
      return null;
    }

    const [board] = stateRows.parse(
      (
        await client.query(
          `SELECT version, baked,
             GREATEST(baked, (SELECT max(seq) FROM public.brick_change),
               (SELECT max(seq) FROM public.arrow_change)) AS seq,
             (SELECT rev FROM public.board_preview) AS preview_rev
           FROM public.board`,
        )
      ).rows,
    );

    if (!board) {
      await client.query('COMMIT');
      return none;
    }

    const result = await work(client, {
      version: board.version,
      baked: board.baked,
      seq: board.seq,
      previewRev: board.preview_rev,
    });
    await client.query('COMMIT');

    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await runner.release();
  }
}

// A chunk baked again from its bricks in id order, with the revision given; deleted when empty
async function bakePlace(client: PoolClient, cx: number, cy: number, rev: number): Promise<void> {
  const { rows } = await client.query(
    `SELECT id, x, y, width, height, fill, border, dashed, text, text_size FROM public.brick
     WHERE cell_y BETWEEN $2 AND $2 + $3 - 1 AND cell_x BETWEEN $1 AND $1 + $3 - 1
     ORDER BY id`,
    [cx * CHUNK_CELLS, cy * CHUNK_CELLS, CHUNK_CELLS],
  );
  const read = brickRows.parse(rows);
  const bricks = bricksOf(read);

  if (bricks.x.length === 0) {
    await client.query('DELETE FROM public.board_chunk WHERE cx = $1 AND cy = $2', [cx, cy]);
    return;
  }

  const chunk = bakeChunk(
    cx,
    cy,
    bricks,
    read.map(({ id }) => id),
  );
  await client.query(
    `INSERT INTO public.board_chunk (cx, cy, count, bytes, rev) VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (cy, cx) DO UPDATE SET count = $3, bytes = $4, rev = $5`,
    [cx, cy, chunk.count, chunk.bytes, rev],
  );
}

// Rows of public.brick as columns
function bricksOf(rows: z.infer<typeof brickRows>): Bricks {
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
