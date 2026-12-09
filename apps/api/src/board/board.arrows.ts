// The arrows in PostgreSQL (docs/specs/arrows.md, Data and API): an arrow change of a batch
// written to public.arrow and logged in public.arrow_change, in the batch's transaction; the
// snapshot of every arrow baked into public.board_arrows with the chunks; the arrows changed
// since, read for the board's description.
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { ARROW_OFFSETS, encodeArrows, type ArrowFields } from '@applied/contracts/arrow';
import type { ArrowChange, ChangedArrow } from '@applied/contracts/change';
import type { PoolClient } from 'pg';
import { z } from 'zod';

const gzipAsync = promisify(gzip);

/** The columns of an arrow, in the order they are written and read. */
const ARROW_COLUMNS = [
  'start_brick',
  'start_side',
  'start_at',
  'start_x',
  'start_y',
  'end_brick',
  'end_side',
  'end_at',
  'end_x',
  'end_y',
  'width',
  'dashed',
  'heads',
  'offsets',
] as const;

const COLUMN_LIST = ARROW_COLUMNS.join(', ');

// The seed's arrows written a statement at a time: 14 parameters each, under PostgreSQL's 65 535
const SEED_BATCH = 4_000;

// A row of public.arrow or public.arrow_change (null columns only in a deleted arrow's change)
const arrowColumns = {
  start_brick: z.coerce.number().nullable(),
  start_side: z.number().nullable(),
  start_at: z.number().nullable(),
  start_x: z.number().nullable(),
  start_y: z.number().nullable(),
  end_brick: z.coerce.number().nullable(),
  end_side: z.number().nullable(),
  end_at: z.number().nullable(),
  end_x: z.number().nullable(),
  end_y: z.number().nullable(),
  width: z.number().nullable(),
  dashed: z.boolean().nullable(),
  heads: z.number().nullable(),
  offsets: z.array(z.number().nullable()).nullable(),
};
const arrowRows = z.array(z.object({ id: z.coerce.number(), ...arrowColumns }));
const liveRows = z.array(
  z.object({
    arrow_id: z.coerce.number(),
    seq: z.coerce.number(),
    op: z.number(),
    ...arrowColumns,
  }),
);
const seqRows = z.array(z.object({ seq: z.coerce.number() })).length(1);
const existsRows = z.array(z.object({ id: z.coerce.number() })).max(1);
const snapshotRows = z.array(z.object({ rev: z.coerce.number(), count: z.number() })).max(1);

/**
 * ArrowRefError
 *
 * Usage:  thrown while saving a batch when an arrow names what is not there: `status` 404 for an
 * arrow that no longer exists, 400 for an end naming a reference no brick of the batch has.
 */
export class ArrowRefError extends Error {
  constructor(
    readonly status: 400 | 404,
    message: string,
  ) {
    super(message);
    this.name = 'ArrowRefError';
  }
}

/**
 * LiveArrow
 *
 * Usage:  an arrow changed after the last bake: its id, the number of its last change, and its
 * fields since (null once deleted).
 */
export interface LiveArrow {
  id: number;
  seq: number;
  arrow: ArrowFields | null;
}

/**
 * ArrowsPlace
 *
 * Usage:  the snapshot the description names: its revision (the last change it holds, 0 when
 * none was baked) and the arrows it holds.
 */
export interface ArrowsPlace {
  rev: number;
  count: number;
}

/**
 * saveArrowChange
 *
 * Args:
 *   - client: the batch's transaction, its lock taken
 *   - change: an arrow's change, checked
 *   - ids:    the ids the batch gave so far, by reference (its created bricks' and arrows'); a
 *             created arrow's is added
 *
 * Returns: the change's number
 * Purpose: the arrow written and its change logged; throws an ArrowRefError for an arrow that
 * no longer exists, or an end naming a reference the batch has not created
 */
export async function saveArrowChange(
  client: PoolClient,
  change: ArrowChange,
  ids: Record<string, number>,
): Promise<number> {
  if (change.op === 'create') {
    const arrow = resolved(change.arrow, ids);
    const [row] = arrowRows.parse(
      (
        await client.query(
          `INSERT INTO public.arrow (${COLUMN_LIST}) VALUES (${placeholders(ARROW_COLUMNS.length)})
           RETURNING id, ${COLUMN_LIST}`,
          valuesOf(arrow),
        )
      ).rows,
    );

    if (!row) {
      throw new Error('An arrow written came back as nothing.');
    }

    ids[change.ref] = row.id;

    return logArrow(client, row.id, 0, arrow);
  }

  const [exists] = existsRows.parse(
    (await client.query('SELECT id FROM public.arrow WHERE id = $1 FOR UPDATE', [change.id])).rows,
  );

  if (!exists) {
    throw new ArrowRefError(404, `No arrow ${String(change.id)}.`);
  }

  if (change.op === 'delete') {
    await client.query('DELETE FROM public.arrow WHERE id = $1', [change.id]);

    return logArrow(client, change.id, 1, null);
  }

  const fields = change.fields;
  const sets: string[] = [];
  const values: unknown[] = [change.id];
  const set = (column: string, value: unknown): void => {
    values.push(value);
    sets.push(`${column} = $${String(values.length)}`);
  };

  for (const name of ['start', 'end'] as const) {
    const end = fields[name];

    if (end) {
      set(`${name}_brick`, brickOf(end.brick, ids));
      set(`${name}_side`, end.side);
      set(`${name}_at`, end.at);
      set(`${name}_x`, end.x);
      set(`${name}_y`, end.y);
    }
  }

  if (fields.width !== undefined) {
    set('width', fields.width);
  }

  if (fields.dashed !== undefined) {
    set('dashed', fields.dashed);
  }

  if (fields.heads !== undefined) {
    set('heads', fields.heads);
  }

  if (fields.offsets !== undefined) {
    set('offsets', fields.offsets);
  }

  const [row] = arrowRows.parse(
    (
      await client.query(
        `UPDATE public.arrow SET ${sets.join(', ')} WHERE id = $1 RETURNING id, ${COLUMN_LIST}`,
        values,
      )
    ).rows,
  );

  if (!row) {
    throw new Error('An arrow written came back as nothing.');
  }

  return logArrow(client, row.id, 0, fieldsOf(row));
}

/**
 * bakeArrows
 *
 * Args:    client: a bake's transaction; baked: the last change baked before; rev: the last
 *          change it bakes
 * Returns: whether the snapshot was written again (it is when an arrow changed since `baked`)
 * Purpose: every arrow encoded in id order, gzipped, stored with `rev`; the arrows' log emptied
 * up to `rev`
 */
export async function bakeArrows(client: PoolClient, baked: number, rev: number): Promise<boolean> {
  const { rows: changed } = await client.query(
    'SELECT 1 FROM public.arrow_change WHERE seq > $1 AND seq <= $2 LIMIT 1',
    [baked, rev],
  );

  if (changed.length === 0) {
    return false;
  }

  const rows = arrowRows.parse(
    (await client.query(`SELECT id, ${COLUMN_LIST} FROM public.arrow ORDER BY id`)).rows,
  );
  const bytes = await gzipAsync(
    encodeArrows(
      rows.map(({ id }) => id),
      rows.map(fieldsOf),
    ),
  );
  await client.query('DELETE FROM public.board_arrows');
  await client.query('INSERT INTO public.board_arrows (rev, count, bytes) VALUES ($1, $2, $3)', [
    rev,
    rows.length,
    bytes,
  ]);
  await client.query('DELETE FROM public.arrow_change WHERE seq <= $1', [rev]);

  return true;
}

/**
 * readArrows
 *
 * Args:    query: a query in the description's transaction; baked: the board's last bake
 * Returns: the snapshot's place, and the arrows changed after `baked`, each one's last change
 */
export async function readArrows(
  query: (sql: string, parameters?: unknown[]) => Promise<unknown>,
  baked: number,
): Promise<{ arrows: ArrowsPlace; liveArrows: LiveArrow[] }> {
  const [snapshot] = snapshotRows.parse(await query('SELECT rev, count FROM public.board_arrows'));
  const live = liveRows.parse(
    await query(
      `SELECT DISTINCT ON (arrow_id) arrow_id, seq, op, ${COLUMN_LIST}
       FROM public.arrow_change WHERE seq > $1 ORDER BY arrow_id, seq DESC`,
      [baked],
    ),
  );

  return {
    arrows: snapshot ?? { rev: 0, count: 0 },
    liveArrows: live.map((row) => ({
      id: row.arrow_id,
      seq: row.seq,
      arrow: row.op === 1 ? null : fieldsOf(row),
    })),
  };
}

/** The query of a snapshot's bytes (gzipped), $1 the board's version and $2 its revision asked:
 * a row with null bytes when the version is current but the snapshot has another revision, no
 * row when the version is not the current one (the shape of AssetCache's reads). */
export const ARROWS_SNAPSHOT_SQL = `SELECT arrows.bytes FROM public.board
  LEFT JOIN public.board_arrows AS arrows ON arrows.rev = $2
  WHERE board.version = $1`;

// The arrow's change logged, with its fields after; its number
async function logArrow(
  client: PoolClient,
  id: number,
  op: 0 | 1,
  arrow: ArrowFields | null,
): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO public.arrow_change (arrow_id, op, ${COLUMN_LIST})
     VALUES ($1, $2, ${placeholders(ARROW_COLUMNS.length, 3)}) RETURNING seq`,
    [id, op, ...(arrow ? valuesOf(arrow) : ARROW_COLUMNS.map(() => null))],
  );
  const [row] = seqRows.parse(rows);

  return row?.seq ?? 0;
}

// An arrow of a change, its ends' references replaced by the ids the batch gave them
function resolved(arrow: ChangedArrow, ids: Record<string, number>): ArrowFields {
  return {
    ...arrow,
    start: { ...arrow.start, brick: brickOf(arrow.start.brick, ids) },
    end: { ...arrow.end, brick: brickOf(arrow.end.brick, ids) },
  };
}

function brickOf(brick: number | string | null, ids: Record<string, number>): number | null {
  if (typeof brick !== 'string') {
    return brick;
  }

  const id = ids[brick];

  if (id === undefined) {
    throw new ArrowRefError(400, `No brick ${brick} created before in the batch.`);
  }

  return id;
}

// An arrow's fields as the columns' values, in ARROW_COLUMNS' order
function valuesOf(arrow: ArrowFields): unknown[] {
  return [
    arrow.start.brick,
    arrow.start.side,
    arrow.start.at,
    arrow.start.x,
    arrow.start.y,
    arrow.end.brick,
    arrow.end.side,
    arrow.end.at,
    arrow.end.x,
    arrow.end.y,
    arrow.width,
    arrow.dashed,
    arrow.heads,
    arrow.offsets,
  ];
}

// A row's arrow columns
type ArrowRow = { [K in keyof typeof arrowColumns]: z.infer<(typeof arrowColumns)[K]> };

// A row's fields (a row of an arrow that exists: no column null but the ends' bricks)
function fieldsOf(row: ArrowRow): ArrowFields {
  return {
    start: {
      brick: row.start_brick,
      side: row.start_side ?? 0,
      at: row.start_at ?? 0,
      x: row.start_x ?? 0,
      y: row.start_y ?? 0,
    },
    end: {
      brick: row.end_brick,
      side: row.end_side ?? 0,
      at: row.end_at ?? 0,
      x: row.end_x ?? 0,
      y: row.end_y ?? 0,
    },
    width: row.width ?? 1,
    dashed: row.dashed ?? false,
    heads: row.heads ?? 0,
    offsets: Array.from({ length: ARROW_OFFSETS }, (_, k) => row.offsets?.[k] ?? null),
  };
}

/**
 * writeSeedArrows
 *
 * Args:    client: the seed's transaction, the arrows' tables emptied; arrows: the board's new
 *          arrows, their ends' bricks by id
 * Returns: once they are stored (ids from 1 in their order) and baked into the snapshot, its
 * revision a number of the changes' sequence, so no later bake's revision names another snapshot
 * Purpose: `pnpm seed --arrows`, the bench's arrows (docs/specs/arrows.md, Seed)
 */
export async function writeSeedArrows(
  client: PoolClient,
  arrows: readonly ArrowFields[],
): Promise<void> {
  if (arrows.length === 0) {
    return;
  }

  for (let first = 0; first < arrows.length; first += SEED_BATCH) {
    const batch = arrows.slice(first, first + SEED_BATCH);
    const rows = batch.map(
      (_, i) => `(${placeholders(ARROW_COLUMNS.length, 1 + i * ARROW_COLUMNS.length)})`,
    );
    await client.query(
      `INSERT INTO public.arrow (${COLUMN_LIST}) VALUES ${rows.join(', ')}`,
      batch.flatMap(valuesOf),
    );
  }

  const [row] = seqRows.parse(
    (await client.query("SELECT nextval('public.brick_change_seq_seq') AS seq")).rows,
  );
  const bytes = await gzipAsync(
    encodeArrows(
      arrows.map((_, i) => i + 1),
      arrows,
    ),
  );
  await client.query('INSERT INTO public.board_arrows (rev, count, bytes) VALUES ($1, $2, $3)', [
    row?.seq ?? 1,
    arrows.length,
    bytes,
  ]);
}

function placeholders(count: number, first = 1): string {
  return Array.from({ length: count }, (_, i) => `$${String(first + i)}`).join(', ');
}
