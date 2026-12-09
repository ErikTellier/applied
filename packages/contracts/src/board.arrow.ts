// The arrow (docs/specs/arrows.md): an elbow line from one end to the other, each end anchored to
// a place along one side of a brick or free on the board; a width, a dash, a head at either end.
// Its route is never stored: the front computes it from the ends. The arrows of a board are
// baked together into one snapshot (an arrow spans any distance, so the chunks, bound to bricks
// that overhang them by at most a brick's side, cannot hold them), read once by the page.
//
// The snapshot, version 4: a header of 16 bytes (the magic "ARW1", the version, the count of
// arrows, the count of bends of them all, uint32 little-endian), then the columns of `count`
// values: the ids, the start's and the end's bricks (uint32, 0 for a free end), the ends' places
// x0, y0, x1, y1, places along their sides at0, at1 and the labels' places along the routes
// (float32); the texts' offsets (uint32, count + 1 of them: text i is the bytes from offset i to
// offset i + 1); every arrow's bends in turn (float32 x, y); the number of bends of each arrow
// (uint8), the flags (uint8: the start's side bits 0–1, the end's bits 2–3, thick bit 4, dashed
// bit 5, heads bits 6–7) and the styles (uint8: the text's size bits 0–1, the colour bits 2–4,
// docs/specs/diamond-and-colours.md); then the texts, one block of UTF-8. 47 bytes an arrow, 8 a
// bend and the texts' bytes; the wider columns first, so each stays aligned. Version 3 is the
// same layout, its colour bits always 0, so it is read as arrows in Ink. Version 2 (no label: 38 bytes an arrow, the bends after the places) and version 1 (a header of
// 12 bytes, three segment offsets an arrow instead of the bends) are still read, their arrows
// without a label (docs/specs/arrow-text.md), version 1's without bends
// (docs/specs/arrow-shaping.md).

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

/** A label's text size when none is given: M (index in TEXT_SIZES), under the bricks' L. */
export const ARROW_TEXT_SIZE = 1;

/** A label's place along its route when none is given: the middle. */
export const LABEL_MIDDLE = 0.5;

/** The most bends an arrow keeps, its route shaped by hand (docs/specs/arrow-shaping.md). */
export const MAX_BENDS = 16;

/** The first four bytes of a snapshot: "ARW1" in ASCII. */
export const ARROWS_MAGIC = 'ARW1';

/** The version of the snapshot's format this codec writes (it reads versions 3, 2 and 1 too). */
export const ARROWS_VERSION = 4;

/** The size of a snapshot's header. */
export const ARROWS_HEADER_BYTES = 16;

/** The size of one arrow across the columns, its bends and its text apart. */
export const ARROW_BYTES = 47;

/** The size of one bend. */
export const BEND_BYTES = 8;

// Version 2: an arrow's size
const V2_ARROW_BYTES = 38;

// Version 1: its header, an arrow's size, its offsets an arrow
const V1_HEADER_BYTES = 12;
const V1_ARROW_BYTES = 49;
const V1_OFFSETS = 3;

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
 * dashed, its heads (HEAD_START | HEAD_END bits) and its bends: the inner corners of a route
 * shaped by hand, x then y, from the start to the end (MAX_BENDS at most); none for the route the
 * page computes from the ends alone. Its label (docs/specs/arrow-text.md): its text (empty for
 * none), the text's size (index in TEXT_SIZES) and its place along the route, 0 at the start to 1
 * at the end, by length. Its colour (docs/specs/diamond-and-colours.md): an index in BRICK_COLORS,
 * for its line, its heads and its label.
 */
export interface ArrowFields<B = number | null> {
  start: ArrowEnd<B>;
  end: ArrowEnd<B>;
  width: number;
  dashed: boolean;
  heads: number;
  bends: number[];
  text: string;
  textSize: number;
  labelAt: number;
  color: number;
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
  const bendCount = arrows.reduce((sum, arrow) => sum + (arrow.bends.length >> 1), 0);
  const encoder = new TextEncoder();
  const texts = arrows.map((arrow) => encoder.encode(arrow.text));
  const textLength = texts.reduce((sum, text) => sum + text.byteLength, 0);
  const buffer = new ArrayBuffer(
    ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bendCount * BEND_BYTES + textLength,
  );
  const header = new DataView(buffer);

  for (let i = 0; i < 4; i += 1) {
    header.setUint8(i, ARROWS_MAGIC.charCodeAt(i));
  }

  header.setUint32(4, ARROWS_VERSION, true);
  header.setUint32(8, count, true);
  header.setUint32(12, bendCount, true);

  const columns = columnsOf(buffer, count, bendCount, textLength);
  let bend = 0;
  let textAt = 0;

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
    columns.labelAt[i] = arrow.labelAt;
    columns.styles[i] = arrowStyleOf(arrow.textSize, arrow.color);
    columns.textOffsets[i] = textAt;
    const text = texts[i] ?? new Uint8Array(0);
    columns.textBytes.set(text, textAt);
    textAt += text.byteLength;
    columns.textOffsets[i + 1] = textAt;

    const bends = arrow.bends.length >> 1;

    if (bends > MAX_BENDS) {
      throw new RangeError(`More than ${String(MAX_BENDS)} bends for id ${String(id)}`);
    }

    columns.bendCounts[i] = bends;
    columns.bendFirsts[i] = bend;

    for (let k = 0; k < bends * 2; k += 1) {
      columns.bends[bend * 2 + k] = arrow.bends[k] ?? 0;
    }

    bend += bends;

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
 * ends' bricks (0 for a free end), places, places along the sides, flags; every arrow's bends in
 * turn (x then y), each arrow's number of bends and the index of its first one; the labels'
 * places along the routes, styles (the text's size and the colour) and texts (offsets, count + 1, into one block of UTF-8).
 */
export interface ArrowColumns {
  count: number;
  id: Uint32Array;
  startBrick: Uint32Array;
  endBrick: Uint32Array;
  x0: Float32Array;
  y0: Float32Array;
  x1: Float32Array;
  y1: Float32Array;
  at0: Float32Array;
  at1: Float32Array;
  bends: Float32Array;
  bendCounts: Uint8Array;
  bendFirsts: Uint32Array;
  flags: Uint8Array;
  labelAt: Float32Array;
  styles: Uint8Array;
  textOffsets: Uint32Array;
  textBytes: Uint8Array;
}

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

  const version = header.getUint32(4, true);

  if (magic !== ARROWS_MAGIC || version < 1 || version > ARROWS_VERSION) {
    throw new RangeError('Not an arrows snapshot of this version');
  }

  const count = header.getUint32(8, true);

  if (version === 1) {
    if (buffer.byteLength !== V1_HEADER_BYTES + count * V1_ARROW_BYTES) {
      throw new RangeError('An arrows snapshot of the wrong length');
    }

    return v1ColumnsOf(buffer, count);
  }

  const bendCount = header.getUint32(12, true);

  if (version === 2) {
    if (
      buffer.byteLength !==
      ARROWS_HEADER_BYTES + count * V2_ARROW_BYTES + bendCount * BEND_BYTES
    ) {
      throw new RangeError('An arrows snapshot of the wrong length');
    }

    return withFirsts(v2ColumnsOf(buffer, count, bendCount), bendCount);
  }

  // The texts' length is the last offset, read before the columns are laid out
  const fixed = ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bendCount * BEND_BYTES;
  // The last of the texts' offsets, after ten columns of 4 bytes and count offsets
  const lastOffset = ARROWS_HEADER_BYTES + count * 44;

  if (buffer.byteLength < fixed) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  const textLength = header.getUint32(lastOffset, true);

  if (buffer.byteLength !== fixed + textLength) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  const columns = columnsOf(buffer, count, bendCount, textLength);

  for (let i = 0; i < count; i += 1) {
    const from = columns.textOffsets[i] ?? 0;
    const to = columns.textOffsets[i + 1] ?? 0;

    if (from > to || to > textLength) {
      throw new RangeError('An arrows snapshot whose texts do not add up');
    }
  }

  return withFirsts(columns, bendCount);
}

// The index of each arrow's first bend, checked against the bends' count
function withFirsts(columns: ArrowColumns, bendCount: number): ArrowColumns {
  const { count } = columns;
  let first = 0;

  for (let i = 0; i < count; i += 1) {
    columns.bendFirsts[i] = first;
    first += columns.bendCounts[i] ?? 0;
  }

  if (first !== bendCount) {
    throw new RangeError('An arrows snapshot whose bends do not add up');
  }

  return columns;
}

const decoder = new TextDecoder();

/**
 * textOf
 *
 * Args:    columns: a snapshot's; i: an arrow's index in them
 * Returns: its label's text, empty for none
 */
export function textOf(columns: ArrowColumns, i: number): string {
  const from = columns.textOffsets[i] ?? 0;
  const to = columns.textOffsets[i + 1] ?? 0;
  return from === to ? '' : decoder.decode(columns.textBytes.subarray(from, to));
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
    bends: Array.from(bendsOf(columns, i)),
    text: textOf(columns, i),
    textSize: (columns.styles[i] ?? ARROW_TEXT_SIZE) & 3,
    labelAt: columns.labelAt[i] ?? LABEL_MIDDLE,
    color: ((columns.styles[i] ?? 0) >> 2) & 7,
  };
}

/**
 * arrowStyleOf
 *
 * Args:    textSize: an index in TEXT_SIZES; color: an index in BRICK_COLORS
 * Returns: the two packed in an arrow's style byte: the size in bits 0–1, the colour in bits 2–4
 */
export function arrowStyleOf(textSize: number, color: number): number {
  return (textSize & 3) | ((color & 7) << 2);
}

/**
 * bendsOf
 *
 * Args:    columns: a snapshot's; i: an arrow's index in them
 * Returns: its bends, x then y, as a view on the columns (empty for none)
 */
export function bendsOf(columns: ArrowColumns, i: number): Float32Array {
  const first = columns.bendFirsts[i] ?? 0;
  return columns.bends.subarray(first * 2, (first + (columns.bendCounts[i] ?? 0)) * 2);
}

// The columns of a snapshot of `count` arrows, `bendCount` bends and `textLength` bytes of
// texts, as views on its buffer
function columnsOf(
  buffer: ArrayBuffer,
  count: number,
  bendCount: number,
  textLength: number,
): ArrowColumns {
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
    labelAt: take((at) => new Float32Array(buffer, at, count), count * 4),
    textOffsets: take((at) => new Uint32Array(buffer, at, count + 1), (count + 1) * 4),
    bends: take((at) => new Float32Array(buffer, at, bendCount * 2), bendCount * BEND_BYTES),
    bendCounts: take((at) => new Uint8Array(buffer, at, count), count),
    flags: take((at) => new Uint8Array(buffer, at, count), count),
    styles: take((at) => new Uint8Array(buffer, at, count), count),
    textBytes: take((at) => new Uint8Array(buffer, at, textLength), textLength),
    bendFirsts: new Uint32Array(count),
    count,
  };
}

// The columns of a snapshot of version 2: no label, every arrow's text empty at the middle
function v2ColumnsOf(buffer: ArrayBuffer, count: number, bendCount: number): ArrowColumns {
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
    bends: take((at) => new Float32Array(buffer, at, bendCount * 2), bendCount * BEND_BYTES),
    bendCounts: take((at) => new Uint8Array(buffer, at, count), count),
    flags: take((at) => new Uint8Array(buffer, at, count), count),
    ...noLabels(count),
    bendFirsts: new Uint32Array(count),
    count,
  };
}

// The label columns of a snapshot written before labels: none, each at the middle
function noLabels(
  count: number,
): Pick<ArrowColumns, 'labelAt' | 'styles' | 'textOffsets' | 'textBytes'> {
  return {
    labelAt: new Float32Array(count).fill(LABEL_MIDDLE),
    styles: new Uint8Array(count).fill(ARROW_TEXT_SIZE),
    textOffsets: new Uint32Array(count + 1),
    textBytes: new Uint8Array(0),
  };
}

// The columns of a snapshot of version 1: its offsets skipped, no bends
function v1ColumnsOf(buffer: ArrayBuffer, count: number): ArrowColumns {
  const at = (column: number): number => V1_HEADER_BYTES + column * count * 4;

  return {
    count,
    id: new Uint32Array(buffer, at(0), count),
    startBrick: new Uint32Array(buffer, at(1), count),
    endBrick: new Uint32Array(buffer, at(2), count),
    x0: new Float32Array(buffer, at(3), count),
    y0: new Float32Array(buffer, at(4), count),
    x1: new Float32Array(buffer, at(5), count),
    y1: new Float32Array(buffer, at(6), count),
    at0: new Float32Array(buffer, at(7), count),
    at1: new Float32Array(buffer, at(8), count),
    bends: new Float32Array(0),
    bendCounts: new Uint8Array(count),
    bendFirsts: new Uint32Array(count),
    flags: new Uint8Array(buffer, at(9 + V1_OFFSETS), count),
    ...noLabels(count),
  };
}

function uint32(value: number): number {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`Not a 32-bit id: ${String(value)}`);
  }

  return value;
}
