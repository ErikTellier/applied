// The changes to a board's bricks (docs/specs/live-layer.md, Key functionality 1): a brick
// created, updated or deleted, sent by the page in batches (POST /v1/board/changes) and checked
// the same way on both sides, here rather than with a schema library, so the page loads nothing
// more. Positions and sizes are rounded to the chunks' step, so a brick baked again lies exactly
// where it was drawn live.
import {
  BORDER_THICK,
  BRICK_FILLS,
  MAX_BRICK_SIDE,
  MAX_TEXT_LENGTH,
  MIN_BRICK_SIDE,
  TEXT_SIZES,
} from './board.brick.js';
import { CHUNK_STEP } from './board.chunk.js';

/** The farthest a brick's corner may lie from the board's origin, in board units: float32 keeps
 * 1/64 unit up to there. */
export const BOARD_EXTENT = 2 ** 18;

/** The most changes a batch may hold. */
export const MAX_BATCH = 500;

/** The step positions and sizes are rounded to, in board units (the chunks' step). */
export const BRICK_STEP = CHUNK_STEP;

/**
 * BrickFields
 *
 * Usage:  a brick's values, as the API stores them and a change carries them: its top-left corner
 * and size in board units, its fill (index in BRICK_FILLS), border (BORDER_NONE to BORDER_THICK),
 * whether the border is dashed, its text and its text's size (index in TEXT_SIZES).
 */
export interface BrickFields {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: number;
  border: number;
  dashed: boolean;
  text: string;
  textSize: number;
}

/**
 * BrickChange
 *
 * Usage:  one change of a batch. A create names its brick by `ref`, a reference of the page's
 * own until the API gives its id; an update carries the fields it changes only.
 */
export type BrickChange =
  | { op: 'create'; ref: string; brick: BrickFields }
  | { op: 'update'; id: number; fields: Partial<BrickFields> }
  | { op: 'delete'; id: number };

/**
 * ChangeError
 *
 * Usage:  thrown by parseChanges: `path` names the value refused (`3.fields.width`), the message
 * says why.
 */
export class ChangeError extends Error {
  constructor(
    readonly path: string,
    reason: string,
  ) {
    super(`${path}: ${reason}`);
    this.name = 'ChangeError';
  }
}

// Each field's check: the value rounded or kept, or a ChangeError
const FIELDS: { [K in keyof BrickFields]: (value: unknown, path: string) => BrickFields[K] } = {
  x: (value, path) => rounded(value, path, -BOARD_EXTENT, BOARD_EXTENT - MAX_BRICK_SIDE),
  y: (value, path) => rounded(value, path, -BOARD_EXTENT, BOARD_EXTENT - MAX_BRICK_SIDE),
  width: (value, path) => rounded(value, path, MIN_BRICK_SIDE, MAX_BRICK_SIDE),
  height: (value, path) => rounded(value, path, MIN_BRICK_SIDE, MAX_BRICK_SIDE),
  fill: (value, path) => integer(value, path, BRICK_FILLS.length - 1),
  border: (value, path) => integer(value, path, BORDER_THICK),
  dashed: (value, path) => {
    if (typeof value !== 'boolean') {
      throw new ChangeError(path, 'not a boolean');
    }

    return value;
  },
  text: (value, path) => {
    if (typeof value !== 'string') {
      throw new ChangeError(path, 'not a string');
    }

    // In code points, as PostgreSQL's char_length counts
    if (Array.from(value).length > MAX_TEXT_LENGTH) {
      throw new ChangeError(path, `longer than ${String(MAX_TEXT_LENGTH)} characters`);
    }

    return value;
  },
  textSize: (value, path) => integer(value, path, TEXT_SIZES.length - 1),
};

const FIELD_NAMES = Object.keys(FIELDS) as (keyof BrickFields)[];

/**
 * parseChanges
 *
 * Args:    body: a batch as received, `{ changes: [...] }`
 * Returns: its changes, checked, positions and sizes rounded to BRICK_STEP
 * Purpose: throws a ChangeError naming the first value refused: a batch empty or over MAX_BATCH,
 * an unknown operation or field, a value of the wrong type or out of the brick's limits, an id
 * that is not a positive integer
 */
export function parseChanges(body: unknown): BrickChange[] {
  const changes = isRecord(body) ? body.changes : undefined;

  if (!Array.isArray(changes)) {
    throw new ChangeError('changes', 'not a list');
  }

  if (changes.length === 0 || changes.length > MAX_BATCH) {
    throw new ChangeError('changes', `not 1 to ${String(MAX_BATCH)} changes`);
  }

  return changes.map((change: unknown, index) => parseChange(change, String(index)));
}

/**
 * parseFields
 *
 * Args:
 *   - value: the fields as received
 *   - path:  where they lie, for the errors
 *   - all:   whether every field is required (a create) or any (an update, one at least)
 * Returns: the fields, checked and rounded
 */
export function parseFields(value: unknown, path: string, all: true): BrickFields;
export function parseFields(value: unknown, path: string, all: false): Partial<BrickFields>;
export function parseFields(value: unknown, path: string, all: boolean): Partial<BrickFields> {
  if (!isRecord(value)) {
    throw new ChangeError(path, 'not an object');
  }

  for (const key of Object.keys(value)) {
    if (!(key in FIELDS)) {
      throw new ChangeError(`${path}.${key}`, 'unknown field');
    }
  }

  const fields: Partial<Record<keyof BrickFields, unknown>> = {};

  for (const name of FIELD_NAMES) {
    if (value[name] === undefined) {
      if (all) {
        throw new ChangeError(`${path}.${name}`, 'missing');
      }

      continue;
    }

    fields[name] = FIELDS[name](value[name], `${path}.${name}`);
  }

  if (Object.keys(fields).length === 0) {
    throw new ChangeError(path, 'no field');
  }

  return fields as Partial<BrickFields>;
}

// One change of a batch, checked
function parseChange(change: unknown, path: string): BrickChange {
  if (!isRecord(change)) {
    throw new ChangeError(path, 'not an object');
  }

  switch (change.op) {
    case 'create': {
      only(change, path, ['op', 'ref', 'brick']);

      if (typeof change.ref !== 'string' || change.ref.length === 0 || change.ref.length > 64) {
        throw new ChangeError(`${path}.ref`, 'not a reference of 1 to 64 characters');
      }

      return {
        op: 'create',
        ref: change.ref,
        brick: parseFields(change.brick, `${path}.brick`, true),
      };
    }
    case 'update':
      only(change, path, ['op', 'id', 'fields']);

      return {
        op: 'update',
        id: brickId(change.id, `${path}.id`),
        fields: parseFields(change.fields, `${path}.fields`, false),
      };
    case 'delete':
      only(change, path, ['op', 'id']);

      return { op: 'delete', id: brickId(change.id, `${path}.id`) };
    default:
      throw new ChangeError(`${path}.op`, 'not create, update or delete');
  }
}

// Refuses any key but those listed
function only(value: Record<string, unknown>, path: string, keys: string[]): void {
  for (const key of Object.keys(value)) {
    if (!keys.includes(key)) {
      throw new ChangeError(`${path}.${key}`, 'unknown field');
    }
  }
}

function brickId(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) {
    throw new ChangeError(path, 'not a brick id');
  }

  return value;
}

function rounded(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new ChangeError(path, 'not a number');
  }

  const result = Math.round(value / BRICK_STEP) * BRICK_STEP;

  if (result < min || result > max) {
    throw new ChangeError(path, `not within ${String(min)} and ${String(max)}`);
  }

  return result;
}

function integer(value: unknown, path: string, max: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > max) {
    throw new ChangeError(path, `not an integer from 0 to ${String(max)}`);
  }

  return value;
}

// An object as received: the keys a batch knows, any other refused by name
interface Received extends Record<string, unknown> {
  changes?: unknown;
  op?: unknown;
  ref?: unknown;
  brick?: unknown;
  id?: unknown;
  fields?: unknown;
}

function isRecord(value: unknown): value is Received {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
