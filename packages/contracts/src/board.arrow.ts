// The arrow (docs/specs/arrows.md): an elbow line from one end to the other, each end anchored to
// a place along one side of a brick or free on the board; a width, a dash, a head at either end.
// Its route is never stored: the front computes it from the ends. The arrows of a board are
// baked together into one snapshot (an arrow spans any distance, so the chunks, bound to bricks
// that overhang them by at most a brick's side, cannot hold them), read once by the page.
//
// The snapshot: a header of 12 bytes (the magic "ARW1", the version, the count, uint32
// little-endian), then the columns of `count` values: the ids, the start's and the end's bricks
// (uint32, 0 for a free end), the ends' places x0, y0, x1, y1 and places along their sides at0,
// at1 (float32), the three segment offsets (float32, NaN for none), then the flags (uint8: the
// start's side bits 0–1, the end's bits 2–3, thick bit 4, dashed bit 5, heads bits 6–7). 49
// bytes an arrow; the wider columns first, so each stays aligned.

/** The sides of a brick an end may be anchored to, by value: top, right, bottom, left. */
export const SIDE_N = 0;
export const SIDE_E = 1;
export const SIDE_S = 2;
export const SIDE_W = 3;

/** The heads, as bits: one at the start, one at the end. */
export const HEAD_START = 1;
export const HEAD_END = 2;

/** The widths an arrow may have, by value (the bricks' border values): thin, thick. */
export const ARROW_THIN = 1;
export const ARROW_THICK = 2;

/** The segment offsets an arrow keeps, set by hand (docs/specs/arrows.md, Key functionality 7). */
export const ARROW_OFFSETS = 3;

/** The first four bytes of a snapshot: "ARW1" in ASCII. */
export const ARROWS_MAGIC = 'ARW1';

/** The version of the snapshot's format this codec reads and writes. */
export const ARROWS_VERSION = 1;

/** The size of a snapshot's header. */
export const ARROWS_HEADER_BYTES = 12;

/** The size of one arrow across the columns. */
export const ARROW_BYTES = 49;

/**
 * ArrowEnd
 *
 * Usage:  one end of an arrow. `brick`: the brick it is anchored to (its id as the API stores it;
 * in a change, the reference of a brick created earlier in the same batch may stand for it; on
 * the page, the brick's key), null for a free end. `side`: SIDE_N to SIDE_W; `at`: the place
 * along that side, 0 at its top or left end, 1 at the other. `x`, `y`: a free end's place on the
 * board, an anchored end's place when it was last saved (where it stays if its brick goes).
 */
export interface ArrowEnd<B = number | null> {
  brick: B;
  side: number;
  at: number;
  x: number;
  y: number;
}

/**
 * ArrowFields
 *
 * Usage:  an arrow's values: its two ends, its width (ARROW_THIN or ARROW_THICK), whether it is
 * dashed, its heads (HEAD_START | HEAD_END bits) and its segment offsets (null where none).
 */
export interface ArrowFields<B = number | null> {
  start: ArrowEnd<B>;
  end: ArrowEnd<B>;
  width: number;
  dashed: boolean;
  heads: number;
  offsets: (number | null)[];
}

/**
 * Arrows
 *
 * Usage:  the arrows of a snapshot, by id, in id order (their drawing order).
 */
export interface Arrows {
  ids: number[];
  arrows: ArrowFields[];
}

/**
 * encodeArrows
 *
 * Args:    ids: the arrows' ids, ascending; arrows: their fields, in the same order
 * Returns: the snapshot's bytes
 * Purpose: throws for an id or a brick that does not fit in 32 bits
 */
export function encodeArrows(ids: readonly number[], arrows: readonly ArrowFields[]): Uint8Array {
  const count = ids.length;
  const buffer = new ArrayBuffer(ARROWS_HEADER_BYTES + count * ARROW_BYTES);
  const header = new DataView(buffer);

  for (let i = 0; i < 4; i += 1) {
    header.setUint8(i, ARROWS_MAGIC.charCodeAt(i));
  }

  header.setUint32(4, ARROWS_VERSION, true);
  header.setUint32(8, count, true);

  const columns = columnsOf(buffer, count);

  for (let i = 0; i < count; i += 1) {
    const arrow = arrows[i];
    const id = ids[i] ?? 0;

    if (!arrow) {
      throw new RangeError(`No arrow for id ${String(id)}`);
    }

    columns.id[i] = uint32(id);
    columns.startBrick[i] = uint32(arrow.start.brick ?? 0);
    columns.endBrick[i] = uint32(arrow.end.brick ?? 0);
    columns.x0[i] = arrow.start.x;
    columns.y0[i] = arrow.start.y;
    columns.x1[i] = arrow.end.x;
    columns.y1[i] = arrow.end.y;
    columns.at0[i] = arrow.start.at;
    columns.at1[i] = arrow.end.at;

    for (let k = 0; k < ARROW_OFFSETS; k += 1) {
      columns.offsets[i * ARROW_OFFSETS + k] = arrow.offsets[k] ?? NaN;
    }

    columns.flags[i] =
      (arrow.start.side & 3) |
      ((arrow.end.side & 3) << 2) |
      (arrow.width === ARROW_THICK ? 16 : 0) |
      (arrow.dashed ? 32 : 0) |
      ((arrow.heads & 3) << 6);
  }

  return new Uint8Array(buffer);
}

/**
 * decodeArrows
 *
 * Args:    bytes: a snapshot
 * Returns: its arrows
 * Purpose: throws for bytes that are not a snapshot of this version, or of the wrong length
 */
export function decodeArrows(bytes: Uint8Array): Arrows {
  const columns = decodeArrowColumns(bytes);
  const { count } = columns;
  const ids: number[] = [];
  const arrows: ArrowFields[] = [];

  for (let i = 0; i < count; i += 1) {
    ids.push(columns.id[i] ?? 0);
    arrows.push(arrowAt(columns, i));
  }

  return { ids, arrows };
}

/**
 * ArrowColumns
 *
 * Usage:  a snapshot's arrows as its columns, `count` values each (views on one buffer): ids,
 * ends' bricks (0 for a free end), places, places along the sides, offsets (ARROW_OFFSETS an
 * arrow, NaN for none) and flags, as the format lays them out.
 */
export type ArrowColumns = ReturnType<typeof columnsOf> & { count: number };

/**
 * decodeArrowColumns
 *
 * Args:    bytes: a snapshot
 * Returns: its columns, without an object an arrow (the page reads 100 000 of them)
 * Purpose: throws for bytes that are not a snapshot of this version, or of the wrong length
 */
export function decodeArrowColumns(bytes: Uint8Array): ArrowColumns {
  if (bytes.byteLength < ARROWS_HEADER_BYTES) {
    throw new RangeError('Not an arrows snapshot: too short');
  }

  // A copy, so the columns are aligned whatever the bytes' offset (a Node Buffer's slice() is a
  // view on its shared pool, so not that)
  const buffer = Uint8Array.prototype.slice.call(bytes).buffer;
  const header = new DataView(buffer);
  const magic = String.fromCharCode(...new Uint8Array(buffer, 0, 4));

  if (magic !== ARROWS_MAGIC || header.getUint32(4, true) !== ARROWS_VERSION) {
    throw new RangeError('Not an arrows snapshot of this version');
  }

  const count = header.getUint32(8, true);

  if (buffer.byteLength !== ARROWS_HEADER_BYTES + count * ARROW_BYTES) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  return { ...columnsOf(buffer, count), count };
}

/**
 * arrowAt
 *
 * Args:    columns: a snapshot's; i: an arrow's index in them
 * Returns: its fields
 */
export function arrowAt(columns: ArrowColumns, i: number): ArrowFields {
  const flags = columns.flags[i] ?? 0;
  const startBrick = columns.startBrick[i] ?? 0;
  const endBrick = columns.endBrick[i] ?? 0;

  return {
    start: {
      brick: startBrick === 0 ? null : startBrick,
      side: flags & 3,
      at: columns.at0[i] ?? 0,
      x: columns.x0[i] ?? 0,
      y: columns.y0[i] ?? 0,
    },
    end: {
      brick: endBrick === 0 ? null : endBrick,
      side: (flags >> 2) & 3,
      at: columns.at1[i] ?? 0,
      x: columns.x1[i] ?? 0,
      y: columns.y1[i] ?? 0,
    },
    width: flags & 16 ? ARROW_THICK : ARROW_THIN,
    dashed: (flags & 32) !== 0,
    heads: (flags >> 6) & 3,
    offsets: Array.from({ length: ARROW_OFFSETS }, (_, k) => {
      const offset = columns.offsets[i * ARROW_OFFSETS + k] ?? NaN;
      return Number.isNaN(offset) ? null : offset;
    }),
  };
}

// The columns of a snapshot of `count` arrows, as views on its buffer
function columnsOf(buffer: ArrayBuffer, count: number) {
  let offset = ARROWS_HEADER_BYTES;
  const take = <T>(make: (at: number) => T, bytes: number): T => {
    const view = make(offset);
    offset += bytes;
    return view;
  };

  return {
    id: take((at) => new Uint32Array(buffer, at, count), count * 4),
    startBrick: take((at) => new Uint32Array(buffer, at, count), count * 4),
    endBrick: take((at) => new Uint32Array(buffer, at, count), count * 4),
    x0: take((at) => new Float32Array(buffer, at, count), count * 4),
    y0: take((at) => new Float32Array(buffer, at, count), count * 4),
    x1: take((at) => new Float32Array(buffer, at, count), count * 4),
    y1: take((at) => new Float32Array(buffer, at, count), count * 4),
    at0: take((at) => new Float32Array(buffer, at, count), count * 4),
    at1: take((at) => new Float32Array(buffer, at, count), count * 4),
    offsets: take(
      (at) => new Float32Array(buffer, at, count * ARROW_OFFSETS),
      count * ARROW_OFFSETS * 4,
    ),
    flags: take((at) => new Uint8Array(buffer, at, count), count),
  };
}

function uint32(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`Not a 32-bit id: ${String(value)}`);
  }

  return value;
}
