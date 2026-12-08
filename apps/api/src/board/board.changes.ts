// Saving the changes to the bricks and arrows (docs/specs/live-layer.md, API; docs/specs/
// arrows.md): a batch written in one transaction, each brick in public.brick and each change in
// the log public.brick_change (an arrow's in public.arrow and public.arrow_change, numbered from
// the same sequence), or nothing when one of them cannot be. Batches take a lock in turn, so their changes are numbered
// in the order they commit: a page that saw change n has seen every change before it.
import {
  isArrowChange,
  type BoardChange,
  type BrickChange,
  type BrickFields,
} from '@applied/contracts/change';
import { chunkOf } from '@applied/contracts/chunk';
import type { PoolClient } from 'pg';
import type { DataSource } from 'typeorm';
import { z } from 'zod';
import { ArrowRefError, saveArrowChange } from './board.arrows.js';

// The advisory lock the batches take in turn (any number of the API's own; "brk" + 1)
const BATCH_LOCK = 0x62726b01;

/** The columns of a brick's fields, in BrickFields' order. */
export const BRICK_COLUMNS = {
  x: 'x',
  y: 'y',
  width: 'width',
  height: 'height',
  fill: 'fill',
  border: 'border',
  dashed: 'dashed',
  text: 'text',
  textSize: 'text_size',
} as const satisfies Record<keyof BrickFields, string>;

const COLUMN_LIST = Object.values(BRICK_COLUMNS).join(', ');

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

const placeRows = z
  .array(z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }))
  .max(1);
const versionRows = z.array(z.object({ version: z.coerce.number() })).max(1);
const seqRows = z.array(z.object({ seq: z.coerce.number() })).length(1);

/**
 * BatchError
 *
 * Usage:  thrown by saveChanges when nothing was written: `status` 404 when a change names a
 * brick or an arrow that no longer exists, 400 when an arrow's end names a reference the batch
 * did not create, 409 when the board is not the version the page has.
 */
export class BatchError extends Error {
  constructor(
    readonly status: 400 | 404 | 409,
    message: string,
  ) {
    super(message);
    this.name = 'BatchError';
  }
}

/**
 * SavedBatch
 *
 * Usage:  the answer to a batch: the number of its last change, and the ids of the bricks it
 * created, by the page's reference.
 */
export interface SavedBatch {
  seq: number;
  ids: Record<string, number>;
}

/**
 * saveChanges
 *
 * Args:
 *   - dataSource: the open pool
 *   - version:    the board's version the page changed
 *   - changes:    the batch, checked (parseChanges), applied in order
 *
 * Returns: the batch's last change number and the created bricks' ids
 * Purpose: POST /v1/board/changes; throws a BatchError (and writes nothing) for a brick that no
 * longer exists or a board seeded again
 */
export async function saveChanges(
  dataSource: DataSource,
  version: number,
  changes: BoardChange[],
): Promise<SavedBatch> {
  const runner = dataSource.createQueryRunner();
  const client = (await runner.connect()) as PoolClient;

  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock($1)', [BATCH_LOCK]);
    const [board] = versionRows.parse(
      (await client.query('SELECT version FROM public.board')).rows,
    );

    if (board?.version !== version) {
      throw new BatchError(409, 'Not the board’s current version.');
    }

    const ids: Record<string, number> = {};
    let seq = 0;

    for (const change of changes) {
      seq = isArrowChange(change)
        ? await saveArrowChange(client, change, ids).catch((error: unknown) => {
            throw error instanceof ArrowRefError
              ? new BatchError(error.status, error.message)
              : error;
          })
        : await saveChange(client, change, ids);
    }

    await client.query('COMMIT');

    return { seq, ids };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await runner.release();
  }
}

// One change: the brick written, the change logged; its number
async function saveChange(
  client: PoolClient,
  change: BrickChange,
  ids: Record<string, number>,
): Promise<number> {
  if (change.op === 'create') {
    const brick = await writeBrick(
      client,
      `INSERT INTO public.brick (${COLUMN_LIST}) VALUES (${placeholders(9)}) RETURNING id, ${COLUMN_LIST}`,
      fieldValues(change.brick),
    );
    ids[change.ref] = brick.id;

    return logChange(client, brick.id, 0, null, brick);
  }

  const before = await placeOf(client, change.id);

  if (change.op === 'delete') {
    await client.query('DELETE FROM public.brick WHERE id = $1', [change.id]);

    return logChange(client, change.id, 1, before, null);
  }

  const names = Object.keys(change.fields) as (keyof BrickFields)[];
  const brick = await writeBrick(
    client,
    `UPDATE public.brick SET ${names.map((name, i) => `${BRICK_COLUMNS[name]} = $${String(i + 2)}`).join(', ')}
     WHERE id = $1 RETURNING id, ${COLUMN_LIST}`,
    [change.id, ...names.map((name) => change.fields[name])],
  );

  return logChange(client, change.id, 0, before, brick);
}

/**
 * Span
 *
 * Usage:  the chunks a brick covers: the one of its top-left corner (cx, cy), and of its
 * bottom-right one (cx2, cy2).
 */
interface Span {
  cx: number;
  cy: number;
  cx2: number;
  cy2: number;
}

// The chunks a brick covers now, the brick locked until the batch ends; a BatchError when it is
// gone
async function placeOf(client: PoolClient, id: number): Promise<Span> {
  const [place] = placeRows.parse(
    (
      await client.query('SELECT x, y, width, height FROM public.brick WHERE id = $1 FOR UPDATE', [
        id,
      ])
    ).rows,
  );

  if (!place) {
    throw new BatchError(404, `No brick ${String(id)}.`);
  }

  const corner = chunkOf(place.x, place.y);
  const end = chunkOf(place.x + place.width, place.y + place.height);

  return { ...corner, cx2: end.cx, cy2: end.cy };
}

// A brick written by an INSERT or UPDATE returning it
async function writeBrick(
  client: PoolClient,
  sql: string,
  values: unknown[],
): Promise<BrickFields & { id: number }> {
  const [row] = brickRows.parse((await client.query(sql, values)).rows);

  if (!row) {
    throw new Error('A brick written came back as nothing.');
  }

  const { text_size: textSize, ...rest } = row;

  return { ...rest, textSize };
}

// The change logged, with the chunks the brick covered and its state after; its number
async function logChange(
  client: PoolClient,
  id: number,
  op: 0 | 1,
  before: Span | null,
  brick: BrickFields | null,
): Promise<number> {
  const { rows } = await client.query(
    `INSERT INTO public.brick_change (brick_id, op, from_cx, from_cy, from_cx2, from_cy2, ${COLUMN_LIST})
     VALUES ($1, $2, $3, $4, $5, $6, ${placeholders(9, 7)}) RETURNING seq`,
    [
      id,
      op,
      before?.cx ?? null,
      before?.cy ?? null,
      before?.cx2 ?? null,
      before?.cy2 ?? null,
      ...(brick ? fieldValues(brick) : nulls(9)),
    ],
  );
  const [row] = seqRows.parse(rows);

  return row?.seq ?? 0;
}

// A brick's fields as the columns' values, in BRICK_COLUMNS' order
function fieldValues(brick: BrickFields): unknown[] {
  return (Object.keys(BRICK_COLUMNS) as (keyof BrickFields)[]).map((name) => brick[name]);
}

function placeholders(count: number, first = 1): string {
  return Array.from({ length: count }, (_, i) => `$${String(first + i)}`).join(', ');
}

function nulls(count: number): null[] {
  return Array.from({ length: count }, () => null);
}
