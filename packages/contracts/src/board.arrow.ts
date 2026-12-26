// The arrow (docs/specs/arrows.md): a line from one end to the other, each end anchored to a place
// along one side of a brick or free on the board; a width, a dash, a head of one of fourteen kinds
// at either end, and a route: elbow, straight or curved (docs/specs/arrow-heads-and-curves.md).
// Its route is never stored: the front computes it from the ends. The arrows of a board are
// baked together into one snapshot (an arrow spans any distance, so the chunks, bound to bricks
// that overhang them by at most a brick's side, cannot hold them), read once by the page.
//
// The snapshot, version 5: a header of 16 bytes (the magic "ARW1", the version, the count of
// arrows, the count of bends of them all, uint32 little-endian), then the columns of `count`
// values: the ids, the start's and the end's bricks (uint32, 0 for a free end), the ends' places
// x0, y0, x1, y1, places along their sides at0, at1 and the labels' places along the routes
// (float32); the texts' offsets (uint32, count + 1 of them: text i is the bytes from offset i to
// offset i + 1); every arrow's bends in turn (float32 x, y); the number of bends of each arrow
// (uint8), the flags (uint8: the start's side bits 0–1, the end's bits 2–3, thick bit 4, dashed
// bit 5, the route bits 6–7), the styles (uint8: the text's size bits 0–1, the colour bits 2–4,
// docs/specs/diamond-and-colours.md) and the heads (uint8: the start's kind bits 0–3, the end's
// bits 4–7); then the texts, one block of UTF-8. 48 bytes an arrow, 8 a bend and the texts'
// bytes; the wider columns first, so each stays aligned. Version 4 has no heads column, its flags'
// bits 6–7 holding a head at the start and at the end (read as Arrow heads, the route an elbow);
// version 3 is version 4 with its colour bits always 0, so it is read as arrows in Ink. Version 2 (no label: 38 bytes an arrow, the bends after the places) and version 1 (a header of
// 12 bytes, three segment offsets an arrow instead of the bends) are still read, their arrows
// without a label (docs/specs/arrow-text.md), version 1's without bends
// (docs/specs/arrow-shaping.md).
//
// Version 6 (docs/specs/groups.md) follows the texts with zero to three bytes, so the next column
// starts on a multiple of 4, then the arrows' groups: their offsets (uint32, count + 1 of them),
// then the groups' ids (uint32), from the outermost to the innermost. Version 5 is read as arrows
// in no group. Version 7 (docs/specs/lock.md) marks a locked arrow by its style's bit 5; version 6
// is read as arrows unlocked.
//
// Version 8 (docs/specs/insides.md) holds the ends' places and the bends as float64, so an arrow in
// a frame's inside, past INSIDE_ORIGIN, keeps them to the 1/32 unit a float32 loses there. The
// float64 columns come first, right after the header: x0, y0, x1, y1, then every bend (x, y), then
// the ids, the ends' bricks, at0, at1, the labels' places and the texts' offsets, then the uint8
// columns, the texts and the groups as in version 7: 64 bytes an arrow, 16 a bend. Versions 7 and
// before are read with their float32 places widened.
//
// Version 9 (docs/specs/free-anchors.md) follows the groups with the ends' hosts: two columns of
// `count` uint32, the arrow the start and the end sit on (0 for none). The style's bit 6 marks a
// carried start and bit 7 a carried end. Version 8 is read with no host and nothing carried.
//
// Version 10 (docs/specs/free-values.md) follows the hosts with the arrows' colours, one uint8 an
// arrow (0 to 254: the theme's 0 to 7, then the board's own), padded to a multiple of 4; the
// style's bits 2–4 then hold the colour only when it is the theme's. Version 9 and before are read
// with their colour from the style.
//
// Version 11 (docs/specs/figma-like-pocs.md, the Storage) follows the colours with four uint8
// columns: the line's own width in half units (0 for Thin or Thick, as the flags say), the label's
// own size in board units (0 for its preset's), the label's line height in percent (0 for the
// default) and the line's kind (bit 0: dotted, its flags then dashed). Version 10 and before are
// read with every one 0.
//
// Version 12 (docs/specs/layouts-without-limits.md, step 2) follows them with the arrows that have
// a place of their own among the bricks: their count (uint32), then their indexes and their orders
// (uint32 each). Every other arrow is drawn over all the bricks, as those of version 11 and before.
import { FIRST_BOARD_COLOR, MAX_GROUP_DEPTH, MAX_GROUP_ID, NO_GROUPS } from './board.brick.js';

/** The sides of a brick an end may be anchored to, by value: top, right, bottom, left. */
export const SIDE_N = 0;
export const SIDE_E = 1;
export const SIDE_S = 2;
export const SIDE_W = 3;

/** The heads an end may have, by value (docs/specs/arrow-heads-and-curves.md): none; the arrows
 * (a filled triangle, an open "V", a hollow triangle); the shapes (a filled and a hollow diamond,
 * a dot, a circle, a bar); the data model's (a crow's foot, and its cardinalities). */
export const HEAD_NONE = 0;
export const HEAD_ARROW = 1;
export const HEAD_OPEN_ARROW = 2;
export const HEAD_TRIANGLE = 3;
export const HEAD_DIAMOND = 4;
export const HEAD_OPEN_DIAMOND = 5;
export const HEAD_DOT = 6;
export const HEAD_CIRCLE = 7;
export const HEAD_BAR = 8;
export const HEAD_MANY = 9;
export const HEAD_ONE = 10;
export const HEAD_ZERO_OR_ONE = 11;
export const HEAD_ONE_OR_MANY = 12;
export const HEAD_ZERO_OR_MANY = 13;

/** How many kinds of heads there are: a head is 0 to HEAD_KINDS - 1. */
export const HEAD_KINDS = 14;

/** The routes an arrow may take, by value: right angles (the default), one straight line, a
 * smooth curve. */
export const ROUTE_ELBOW = 0;
export const ROUTE_STRAIGHT = 1;
export const ROUTE_CURVED = 2;

/** How many routes there are: a route is 0 to ROUTES - 1. */
export const ROUTES = 3;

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

/** The version of the snapshot's format this codec writes (it reads versions 4 to 1 too). */
export const ARROWS_VERSION = 13;

/** The version before the arrows hidden and named (docs/specs/layers-and-modes.md): read with
 * neither. */
export const ARROWS_VERSION_BEFORE_LAYERS = 12;

/** The version before the arrows' orders (docs/specs/layouts-without-limits.md): read with every
 * arrow over the bricks. */
export const ARROWS_VERSION_BEFORE_ORDERS = 11;

/** An arrow's order in the columns when it has none of its own: over every brick. */
export const NO_ARROW_ORDER = 0xffff_ffff;

/** The version before the POCs' values (docs/specs/figma-like-pocs.md): read with every one 0. */
export const ARROWS_VERSION_BEFORE_POCS = 10;

/** The size of a snapshot's header. */
export const ARROWS_HEADER_BYTES = 16;

/**
 * The size of one arrow across the columns before its texts, its bends apart; the columns after
 * them (groups, hosts, colours and, from version 11, POC_ARROW_BYTES) add theirs.
 */
export const ARROW_BYTES = 64;

/** The bytes of an arrow's POCs' values (version 11): its line width, label size and line
 * height, and its line's kind. */
export const POC_ARROW_BYTES = 4;

// Versions 5 to 7: an arrow's size (float32 places)
const V7_ARROW_BYTES = 48;

// Versions 3 and 4: an arrow's size (no heads column)
const V4_ARROW_BYTES = 47;

/** The size of one bend: two float64. */
export const BEND_BYTES = 16;

// Versions 2 to 7: a bend's size (two float32)
const V7_BEND_BYTES = 8;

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
 *
 * Free anchors (docs/specs/free-anchors.md): `arrow`, the arrow the end sits on (its host; id,
 * ref or key as `brick`), at `at` along the host's drawn length; its `brick` is then null and its
 * side 0. `carried`: a free end that keeps its offset from the other end, anchored: its `x`, `y`
 * are then that offset. Both are left out (or null and false) for an end of neither kind.
 */
export interface ArrowEnd<B = number | null> {
  brick: B;
  side: number;
  at: number;
  x: number;
  y: number;
  arrow?: B | null | undefined;
  carried?: boolean | undefined;
}

/**
 * ArrowFields
 *
 * Usage:  an arrow's values: its two ends, its width (ARROW_THIN or ARROW_THICK), whether it is
 * dashed, the head at its start and at its end (HEAD_NONE to HEAD_ZERO_OR_MANY), its route
 * (ROUTE_ELBOW, ROUTE_STRAIGHT or ROUTE_CURVED) and its bends: the inner corners of an elbow
 * shaped by hand, or the points a curve passes through, x then y, from the start to the end
 * (MAX_BENDS at most); none for the route the page computes from the ends alone. Its label (docs/specs/arrow-text.md): its text (empty for
 * none), the text's size (index in TEXT_SIZES) and its place along the route, 0 at the start to 1
 * at the end, by length. Its colour (docs/specs/diamond-and-colours.md): an index in BRICK_COLORS,
 * for its line, its heads and its label. Its groups (docs/specs/groups.md): the ids of the groups
 * holding it, from the outermost to the innermost, none for an arrow in no group. Whether it is
 * locked (docs/specs/lock.md): it keeps its ends and bends.
 */
export interface ArrowFields<B = number | null> {
  start: ArrowEnd<B>;
  end: ArrowEnd<B>;
  width: number;
  dashed: boolean;
  startHead: number;
  endHead: number;
  route: number;
  bends: number[];
  text: string;
  textSize: number;
  labelAt: number;
  color: number;
  groups: number[];
  locked: boolean;
  /** The values of the POCs (docs/specs/figma-like-pocs.md, the Storage), each absent or 0
   * (false) for today's look: the line's own width in half units (1 to 24; Thin or Thick as
   * `width` says when absent), the label's own size in board units (8 to 128), its line height
   * in percent (100 to 200), and dots (a dashed line's: `dashed` is then true). */
  lineWidth?: number;
  textPx?: number;
  lineHeight?: number;
  dotted?: boolean;
  /** Its place among the bricks, in their order (docs/specs/layouts-without-limits.md, step 2):
   * drawn over the bricks of that order and under those past it; absent or null for over them
   * all. */
  order?: number | null;
  /** Whether it is hidden, and the name it was given in the layers
   * (docs/specs/layers-and-modes.md); absent, false or '' for one shown, with none. */
  hidden?: boolean;
  name?: string;
  /** A relation's definition (board.database.ts, docs/specs/database-diagram.md), absent or '' for an
   * arrow that is none. */
  definition?: string;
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
  const groupLength = arrows.reduce((sum, arrow) => {
    if (
      arrow.groups.length > MAX_GROUP_DEPTH ||
      arrow.groups.some((id) => !Number.isInteger(id) || id < 1 || id > MAX_GROUP_ID)
    ) {
      throw new RangeError(`No such groups: ${arrow.groups.join(', ')}`);
    }

    return sum + arrow.groups.length;
  }, 0);
  const groupsAt = groupsOffsetAt(count, bendCount, textLength);
  const hostsAt = groupsAt + (count + 1 + groupLength) * 4;
  // The colours' column after the hosts, padded to a multiple of 4
  const paintsAt = hostsAt + count * 8;
  // The POCs' four columns after the colours (version 11)
  const pocsAt = paintsAt + Math.ceil(count / 4) * 4;
  // The arrows with an order of their own, after the POCs' values (version 12)
  const ordersAt = pocsAt + count * POC_ARROW_BYTES;
  const ordered = arrows.flatMap((arrow, i) => ((arrow.order ?? null) === null ? [] : [i]));
  // The arrows hidden or named, after the orders (version 13)
  const layersAt = ordersAt + 4 + ordered.length * 8;
  const listed = arrows.flatMap((arrow, i) =>
    arrow.hidden === true || (arrow.name ?? '') !== '' || (arrow.definition ?? '') !== ''
      ? [i]
      : [],
  );
  // The relations' definitions, each after its arrow's name (docs/specs/database-diagram.md)
  const definitions = listed.map((i) => encoder.encode(arrows[i]?.definition ?? ''));
  const names = listed.map((i) => encoder.encode(arrows[i]?.name ?? ''));
  const namesAt = layersEnd(layersAt, listed.length);
  const namesLength = names.reduce(
    (sum, name) => sum + (name.byteLength === 0 ? 0 : 2 + name.byteLength),
    definitions.reduce((sum, text) => sum + (text.byteLength === 0 ? 0 : 4 + text.byteLength), 0),
  );
  const buffer = new ArrayBuffer(Math.ceil((namesAt + namesLength) / 4) * 4);
  const startArrow = new Uint32Array(buffer, hostsAt, count);
  const endArrow = new Uint32Array(buffer, hostsAt + count * 4, count);
  const colors = new Uint8Array(buffer, paintsAt, count);
  const pocs = pocColumns(buffer, pocsAt, count);
  const header = new DataView(buffer);

  for (let i = 0; i < 4; i += 1) {
    header.setUint8(i, ARROWS_MAGIC.charCodeAt(i));
  }

  header.setUint32(4, ARROWS_VERSION, true);
  header.setUint32(8, count, true);
  header.setUint32(12, bendCount, true);
  header.setUint32(ordersAt, ordered.length, true);
  ordered.forEach((i, n) => {
    header.setUint32(ordersAt + 4 + n * 4, i, true);
    header.setUint32(ordersAt + 4 + (ordered.length + n) * 4, uint32(arrows[i]?.order ?? 0), true);
  });

  header.setUint32(layersAt, listed.length, true);
  let nameAt = namesAt;
  listed.forEach((i, n) => {
    const name = names[n] ?? new Uint8Array(0);
    const definition = definitions[n] ?? new Uint8Array(0);
    header.setUint32(layersAt + 4 + n * 4, i, true);
    header.setUint8(
      layersAt + 4 + listed.length * 4 + n,
      (arrows[i]?.hidden === true ? HIDDEN_ARROW : 0) |
        (name.byteLength === 0 ? 0 : NAMED_ARROW) |
        (definition.byteLength === 0 ? 0 : DEFINED_ARROW),
    );

    if (name.byteLength !== 0) {
      header.setUint16(nameAt, name.byteLength, true);
      new Uint8Array(buffer, nameAt + 2).set(name);
      nameAt += 2 + name.byteLength;
    }

    if (definition.byteLength !== 0) {
      header.setUint32(nameAt, definition.byteLength, true);
      new Uint8Array(buffer, nameAt + 4).set(definition);
      nameAt += 4 + definition.byteLength;
    }
  });

  const columns = {
    ...wideColumnsOf(buffer, count, bendCount, textLength),
    ...groupColumns(buffer, groupsAt, count, groupLength),
  };
  let bend = 0;
  let textAt = 0;
  let groupAt = 0;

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
    colors[i] = arrow.color;
    pocs.lineWidths[i] = arrow.lineWidth ?? 0;
    pocs.textPxs[i] = arrow.textPx ?? 0;
    pocs.lineHeights[i] = arrow.lineHeight ?? 0;
    pocs.lines[i] = arrow.dotted === true ? DOTTED_LINE : 0;
    columns.styles[i] =
      arrowStyleOf(arrow.textSize, arrow.color < FIRST_BOARD_COLOR ? arrow.color : 0) |
      (arrow.locked ? LOCKED_STYLE : 0) |
      (arrow.start.carried === true ? CARRIED_START_STYLE : 0) |
      (arrow.end.carried === true ? CARRIED_END_STYLE : 0);
    startArrow[i] = uint32(arrow.start.arrow ?? 0);
    endArrow[i] = uint32(arrow.end.arrow ?? 0);
    columns.heads[i] = arrowHeadsOf(arrow.startHead, arrow.endHead);
    columns.textOffsets[i] = textAt;
    const text = texts[i] ?? new Uint8Array(0);
    columns.textBytes.set(text, textAt);
    textAt += text.byteLength;
    columns.textOffsets[i + 1] = textAt;
    columns.groupOffsets[i] = groupAt;
    columns.groupIds.set(arrow.groups, groupAt);
    groupAt += arrow.groups.length;
    columns.groupOffsets[i + 1] = groupAt;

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
      ((arrow.route & 3) << 6);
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
 * places along the routes, styles (the text's size and the colour), heads (the start's kind and
 * the end's) and texts (offsets, count + 1, into one block of UTF-8); the groups (offsets,
 * count + 1, into one column of ids; docs/specs/groups.md).
 */
export interface ArrowColumns {
  count: number;
  id: Uint32Array;
  startBrick: Uint32Array;
  endBrick: Uint32Array;
  x0: Float64Array;
  y0: Float64Array;
  x1: Float64Array;
  y1: Float64Array;
  at0: Float32Array;
  at1: Float32Array;
  bends: Float64Array;
  bendCounts: Uint8Array;
  bendFirsts: Uint32Array;
  flags: Uint8Array;
  labelAt: Float32Array;
  styles: Uint8Array;
  heads: Uint8Array;
  textOffsets: Uint32Array;
  textBytes: Uint8Array;
  groupOffsets: Uint32Array;
  groupIds: Uint32Array;
  startArrow: Uint32Array;
  endArrow: Uint32Array;
  /** The arrows' colours, 0 to 254 (docs/specs/free-values.md) */
  colors: Uint8Array;
  /** The POCs' values (docs/specs/figma-like-pocs.md): each arrow's line width in half units,
   * label size in board units, label line height in percent (0 for none of its own), and line's
   * kind (bit 0: dotted) */
  lineWidths: Uint8Array;
  textPxs: Uint8Array;
  lineHeights: Uint8Array;
  lines: Uint8Array;
  /** Their places among the bricks (docs/specs/layouts-without-limits.md), NO_ARROW_ORDER for one
   * drawn over them all */
  orders: Uint32Array;
  /** Those hidden (1), and the names given, by index (docs/specs/layers-and-modes.md) */
  hidden: Uint8Array;
  names: ReadonlyMap<number, string>;
  /** The relations' definitions, by index (docs/specs/database-diagram.md) */
  definitions: ReadonlyMap<number, string>;
}

// The flags of an arrow hidden, and of one with a name (version 13)
const HIDDEN_ARROW = 1;
const NAMED_ARROW = 2;
// The flag of a relation, an arrow with a definition: one more bit of the same list, so a snapshot
// without one is what it was and the version did not change (docs/specs/database-diagram.md)
const DEFINED_ARROW = 4;

// Where the names of the arrows hidden or named start: their count, their indexes, their flags, to a
// multiple of 4
function layersEnd(layersAt: number, layers: number): number {
  return Math.ceil((layersAt + 4 + layers * 5) / 4) * 4;
}

// The arrows hidden or named of a snapshot of version 13, and where their list ends; none for one
// before (layersAt undefined)
function layerColumns(
  header: DataView,
  layersAt: number | undefined,
  count: number,
): Pick<ArrowColumns, 'hidden' | 'names' | 'definitions'> & { end: number } {
  const hidden = new Uint8Array(count);
  const names = new Map<number, string>();
  const definitions = new Map<number, string>();

  if (layersAt === undefined) {
    return { hidden, names, definitions, end: 0 };
  }

  const within = (end: number): void => {
    if (end > header.byteLength) {
      throw new RangeError('An arrows snapshot of the wrong length');
    }
  };
  within(layersAt + 4);
  const listed = header.getUint32(layersAt, true);
  let nameAt = layersEnd(layersAt, listed);
  within(nameAt);

  for (let n = 0; n < listed; n += 1) {
    const i = header.getUint32(layersAt + 4 + n * 4, true);
    const flags = header.getUint8(layersAt + 4 + listed * 4 + n);

    if (i >= count) {
      throw new RangeError('An arrows snapshot whose names are of no arrow');
    }

    hidden[i] = flags & HIDDEN_ARROW;

    if ((flags & NAMED_ARROW) !== 0) {
      within(nameAt + 2);
      const length = header.getUint16(nameAt, true);
      within(nameAt + 2 + length);
      names.set(i, decoder.decode(new Uint8Array(header.buffer, nameAt + 2, length)));
      nameAt += 2 + length;
    }

    if ((flags & DEFINED_ARROW) !== 0) {
      within(nameAt + 4);
      const length = header.getUint32(nameAt, true);
      within(nameAt + 4 + length);
      definitions.set(i, decoder.decode(new Uint8Array(header.buffer, nameAt + 4, length)));
      nameAt += 4 + length;
    }
  }

  return { hidden, names, definitions, end: Math.ceil(nameAt / 4) * 4 };
}

// The line's kind's bit marking a dotted line (version 11)
const DOTTED_LINE = 1;

// A text's own first character may be U+FEFF, which a decoder drops unless told
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

// The POCs' four columns of a snapshot of version 11, views on its buffer
function pocColumns(
  buffer: ArrayBuffer,
  at: number,
  count: number,
): Pick<ArrowColumns, 'lineWidths' | 'textPxs' | 'lineHeights' | 'lines'> {
  return {
    lineWidths: new Uint8Array(buffer, at, count),
    textPxs: new Uint8Array(buffer, at + count, count),
    lineHeights: new Uint8Array(buffer, at + count * 2, count),
    lines: new Uint8Array(buffer, at + count * 3, count),
  };
}

// The orders of a snapshot of version 12, a column of them all; NO_ARROW_ORDER for every arrow of
// one before (ordersAt undefined)
function orderColumn(
  header: DataView,
  ordersAt: number | undefined,
  count: number,
): Pick<ArrowColumns, 'orders'> {
  const orders = new Uint32Array(count).fill(NO_ARROW_ORDER);

  if (ordersAt !== undefined) {
    const ordered = header.getUint32(ordersAt, true);

    for (let n = 0; n < ordered; n += 1) {
      const i = header.getUint32(ordersAt + 4 + n * 4, true);

      if (i >= count) {
        throw new RangeError('An arrows snapshot whose orders name no arrow');
      }

      orders[i] = header.getUint32(ordersAt + 4 + (ordered + n) * 4, true);
    }
  }

  return { orders };
}

// The POCs' columns of a snapshot before version 11: every value 0
function noPocs(
  count: number,
): Pick<ArrowColumns, 'lineWidths' | 'textPxs' | 'lineHeights' | 'lines'> {
  return pocColumns(new ArrayBuffer(count * POC_ARROW_BYTES), 0, count);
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

    return withStyleColors(
      withHeadBits(
        widened({
          ...v1ColumnsOf(buffer, count),
          ...noGroups(count),
          ...noHosts(count),
          colors: new Uint8Array(count),
          ...noPocs(count),
          ...orderColumn(header, undefined, count),
          ...layerColumns(header, undefined, count),
        }),
      ),
    );
  }

  const bendCount = header.getUint32(12, true);

  if (version === 2) {
    if (
      buffer.byteLength !==
      ARROWS_HEADER_BYTES + count * V2_ARROW_BYTES + bendCount * V7_BEND_BYTES
    ) {
      throw new RangeError('An arrows snapshot of the wrong length');
    }

    return withStyleColors(
      withHeadBits(
        withFirsts(
          widened({
            ...v2ColumnsOf(buffer, count, bendCount),
            ...noGroups(count),
            ...noHosts(count),
            colors: new Uint8Array(count),
            ...noPocs(count),
            ...orderColumn(header, undefined, count),
            ...layerColumns(header, undefined, count),
          }),
          bendCount,
        ),
      ),
    );
  }

  // The texts' length is the last offset, read before the columns are laid out
  const wide = version >= 8;
  const arrowBytes = wide ? ARROW_BYTES : version >= 5 ? V7_ARROW_BYTES : V4_ARROW_BYTES;
  const bendBytes = wide ? BEND_BYTES : V7_BEND_BYTES;
  const fixed = ARROWS_HEADER_BYTES + count * arrowBytes + 4 + bendCount * bendBytes;
  // The last of the texts' offsets: after ten columns of 4 bytes and count offsets; from version 8
  // after four of 8 bytes, the bends, six of 4 bytes and count offsets
  const lastOffset = wide
    ? ARROWS_HEADER_BYTES + count * 60 + bendCount * BEND_BYTES
    : ARROWS_HEADER_BYTES + count * 44;

  if (buffer.byteLength < fixed) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  const textLength = header.getUint32(lastOffset, true);
  const grouped = version >= 6;
  const groupsAt = wide
    ? groupsOffsetAt(count, bendCount, textLength)
    : v7GroupsOffsetAt(count, bendCount, textLength);
  let groupLength = 0;

  if (grouped) {
    if (buffer.byteLength < groupsAt + (count + 1) * 4) {
      throw new RangeError('An arrows snapshot of the wrong length');
    }

    groupLength = header.getUint32(groupsAt + count * 4, true);
  }

  const hosted = version >= 9;
  const painted = version >= 10;
  const pocked = version > ARROWS_VERSION_BEFORE_POCS;
  const hostsAt = groupsAt + (count + 1 + groupLength) * 4;
  const paintsAt = hostsAt + count * 8;
  const pocsAt = paintsAt + Math.ceil(count / 4) * 4;
  const ordersAt = pocsAt + count * POC_ARROW_BYTES;
  const ranked = version > ARROWS_VERSION_BEFORE_ORDERS;

  if (ranked && buffer.byteLength < ordersAt + 4) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  const layered = version > ARROWS_VERSION_BEFORE_LAYERS;
  const layersAt = ranked ? ordersAt + 4 + header.getUint32(ordersAt, true) * 8 : ordersAt;
  const { end: layersTo, ...layers } = layerColumns(header, layered ? layersAt : undefined, count);
  const length = layered
    ? layersTo
    : ranked
      ? layersAt
      : pocked
        ? ordersAt
        : painted
          ? pocsAt
          : hosted
            ? paintsAt
            : grouped
              ? hostsAt
              : fixed + textLength;

  if (buffer.byteLength !== length) {
    throw new RangeError('An arrows snapshot of the wrong length');
  }

  const groups = grouped ? groupColumns(buffer, groupsAt, count, groupLength) : noGroups(count);
  const hosts = hosted
    ? {
        startArrow: new Uint32Array(buffer, hostsAt, count),
        endArrow: new Uint32Array(buffer, hostsAt + count * 4, count),
      }
    : noHosts(count);
  const colors = painted ? new Uint8Array(buffer, paintsAt, count) : new Uint8Array(count);
  const pocs = {
    ...(pocked ? pocColumns(buffer, pocsAt, count) : noPocs(count)),
    ...orderColumn(header, ranked ? ordersAt : undefined, count),
    ...layers,
  };

  const columns = wide
    ? {
        ...wideColumnsOf(buffer, count, bendCount, textLength),
        ...groups,
        ...hosts,
        colors,
        ...pocs,
      }
    : widened({
        ...columnsOf(buffer, count, bendCount, textLength, version >= 5),
        ...groups,
        ...hosts,
        colors,
        ...pocs,
      });

  for (let i = 0; i < count; i += 1) {
    const from = columns.textOffsets[i] ?? 0;
    const to = columns.textOffsets[i + 1] ?? 0;

    if (from > to || to > textLength) {
      throw new RangeError('An arrows snapshot whose texts do not add up');
    }
  }

  const checked = withFirsts(columns, bendCount);
  const headed = version >= 5 ? checked : withHeadBits(checked);
  return painted ? headed : withStyleColors(headed);
}

// A snapshot before version 10: its colours from the styles' bits 2–4, the theme's
function withStyleColors(columns: ArrowColumns): ArrowColumns {
  for (let i = 0; i < columns.count; i += 1) {
    columns.colors[i] = ((columns.styles[i] ?? 0) >> 2) & 7;
  }

  return columns;
}

// A snapshot of version 4 or before: its flags' bits 6–7, a head at the start and at the end,
// turned into Arrow heads in the heads' column, and its route an elbow
function withHeadBits(columns: ArrowColumns): ArrowColumns {
  const { count, flags, heads } = columns;

  for (let i = 0; i < count; i += 1) {
    const bits = (flags[i] ?? 0) >> 6;
    heads[i] = arrowHeadsOf(bits & 1 ? HEAD_ARROW : HEAD_NONE, bits & 2 ? HEAD_ARROW : HEAD_NONE);
    flags[i] = (flags[i] ?? 0) & 63;
  }

  return columns;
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
  const style = columns.styles[i] ?? 0;

  return {
    start: withAnchor(
      {
        brick: startBrick === 0 ? null : startBrick,
        side: flags & 3,
        at: columns.at0[i] ?? 0,
        x: columns.x0[i] ?? 0,
        y: columns.y0[i] ?? 0,
      },
      columns.startArrow[i] ?? 0,
      (style & CARRIED_START_STYLE) !== 0,
    ),
    end: withAnchor(
      {
        brick: endBrick === 0 ? null : endBrick,
        side: (flags >> 2) & 3,
        at: columns.at1[i] ?? 0,
        x: columns.x1[i] ?? 0,
        y: columns.y1[i] ?? 0,
      },
      columns.endArrow[i] ?? 0,
      (style & CARRIED_END_STYLE) !== 0,
    ),
    width: flags & 16 ? ARROW_THICK : ARROW_THIN,
    dashed: (flags & 32) !== 0,
    startHead: (columns.heads[i] ?? 0) & 15,
    endHead: (columns.heads[i] ?? 0) >> 4,
    route: (flags >> 6) & 3,
    bends: Array.from(bendsOf(columns, i)),
    text: textOf(columns, i),
    textSize: (columns.styles[i] ?? ARROW_TEXT_SIZE) & 3,
    labelAt: columns.labelAt[i] ?? LABEL_MIDDLE,
    color: columns.colors[i] ?? 0,
    groups: groupsOf(columns, i),
    locked: ((columns.styles[i] ?? 0) & LOCKED_STYLE) !== 0,
    ...pocsOf(columns, i),
  };
}

// An arrow's POCs' values and its order, each set only when it is not the default, so an arrow of today's look reads as
// it did before them
function pocsOf(
  columns: ArrowColumns,
  i: number,
): Pick<
  ArrowFields,
  'lineWidth' | 'textPx' | 'lineHeight' | 'dotted' | 'order' | 'hidden' | 'name' | 'definition'
> {
  const values: ReturnType<typeof pocsOf> = {};
  const lineWidth = columns.lineWidths[i] ?? 0;
  const textPx = columns.textPxs[i] ?? 0;
  const lineHeight = columns.lineHeights[i] ?? 0;

  if (lineWidth !== 0) {
    values.lineWidth = lineWidth;
  }

  if (textPx !== 0) {
    values.textPx = textPx;
  }

  if (lineHeight !== 0) {
    values.lineHeight = lineHeight;
  }

  if (((columns.lines[i] ?? 0) & DOTTED_LINE) !== 0) {
    values.dotted = true;
  }

  const order = columns.orders[i] ?? NO_ARROW_ORDER;

  if (order !== NO_ARROW_ORDER) {
    values.order = order;
  }

  if (columns.hidden[i] === 1) {
    values.hidden = true;
  }

  const name = columns.names.get(i);

  if (name !== undefined) {
    values.name = name;
  }

  const definition = columns.definitions.get(i);

  if (definition !== undefined) {
    values.definition = definition;
  }

  return values;
}

// An end with its host and its carrying set only when it has them, so an end of neither kind
// reads as it did before free anchors
function withAnchor(end: ArrowEnd, arrow: number, carried: boolean): ArrowEnd {
  if (arrow !== 0) {
    end.arrow = arrow;
  }

  if (carried) {
    end.carried = true;
  }

  return end;
}

/**
 * groupsOf
 *
 * Args:    columns: a snapshot's; i: an arrow's index in them
 * Returns: the ids of the groups holding it, from the outermost to the innermost
 */
export function groupsOf(
  columns: Pick<ArrowColumns, 'groupOffsets' | 'groupIds'>,
  i: number,
): number[] {
  const from = columns.groupOffsets[i] ?? 0;
  const to = columns.groupOffsets[i + 1] ?? 0;
  return to > from ? Array.from(columns.groupIds.subarray(from, to)) : (NO_GROUPS as number[]);
}

// Where the groups start (version 8): after the texts, on the next multiple of 4
function groupsOffsetAt(count: number, bendCount: number, textLength: number): number {
  return (
    Math.ceil(
      (ARROWS_HEADER_BYTES + count * ARROW_BYTES + 4 + bendCount * BEND_BYTES + textLength) / 4,
    ) * 4
  );
}

// Where the groups start in versions 6 and 7 (float32 places)
function v7GroupsOffsetAt(count: number, bendCount: number, textLength: number): number {
  return (
    Math.ceil(
      (ARROWS_HEADER_BYTES + count * V7_ARROW_BYTES + 4 + bendCount * V7_BEND_BYTES + textLength) /
        4,
    ) * 4
  );
}

// The columns of a snapshot before version 8, its float32 places and bends widened to float64:
// the page reads one type whatever the version
function widened(
  columns: Omit<ArrowColumns, 'x0' | 'y0' | 'x1' | 'y1' | 'bends'> & {
    x0: Float32Array;
    y0: Float32Array;
    x1: Float32Array;
    y1: Float32Array;
    bends: Float32Array;
  },
): ArrowColumns {
  return {
    ...columns,
    x0: Float64Array.from(columns.x0),
    y0: Float64Array.from(columns.y0),
    x1: Float64Array.from(columns.x1),
    y1: Float64Array.from(columns.y1),
    bends: Float64Array.from(columns.bends),
  };
}

// The groups' columns of a snapshot of version 6, views on its buffer
function groupColumns(
  buffer: ArrayBuffer,
  at: number,
  count: number,
  groupLength: number,
): Pick<ArrowColumns, 'groupOffsets' | 'groupIds'> {
  return {
    groupOffsets: new Uint32Array(buffer, at, count + 1),
    groupIds: new Uint32Array(buffer, at + (count + 1) * 4, groupLength),
  };
}

// The hosts' columns of a snapshot before version 9: every end on no arrow
function noHosts(count: number): Pick<ArrowColumns, 'startArrow' | 'endArrow'> {
  return { startArrow: new Uint32Array(count), endArrow: new Uint32Array(count) };
}

// The groups' columns of a snapshot before version 6: every arrow in none
function noGroups(count: number): Pick<ArrowColumns, 'groupOffsets' | 'groupIds'> {
  return { groupOffsets: new Uint32Array(count + 1), groupIds: new Uint32Array(0) };
}

/**
 * arrowStyleOf
 *
 * Args:    textSize: an index in TEXT_SIZES; color: an index in BRICK_COLORS
 * Returns: the two packed in an arrow's style byte: the size in bits 0–1, the colour in bits 2–4
 */
// The style's bit marking a locked arrow (docs/specs/lock.md), and those marking a carried start
// and a carried end (docs/specs/free-anchors.md)
const LOCKED_STYLE = 32;
const CARRIED_START_STYLE = 64;
const CARRIED_END_STYLE = 128;

export function arrowStyleOf(textSize: number, color: number): number {
  return (textSize & 3) | ((color & 7) << 2);
}

/**
 * arrowHeadsOf
 *
 * Args:    startHead, endHead: the heads' kinds, HEAD_NONE to HEAD_ZERO_OR_MANY
 * Returns: the two packed in an arrow's heads byte: the start's in bits 0–3, the end's in 4–7
 */
export function arrowHeadsOf(startHead: number, endHead: number): number {
  return (startHead & 15) | ((endHead & 15) << 4);
}

/**
 * bendsOf
 *
 * Args:    columns: a snapshot's; i: an arrow's index in them
 * Returns: its bends, x then y, as a view on the columns (empty for none)
 */
export function bendsOf(columns: ArrowColumns, i: number): Float64Array {
  const first = columns.bendFirsts[i] ?? 0;
  return columns.bends.subarray(first * 2, (first + (columns.bendCounts[i] ?? 0)) * 2);
}

// The columns a snapshot before version 8 holds, its places and bends float32
type NarrowColumns = Omit<
  ArrowColumns,
  | 'groupOffsets'
  | 'groupIds'
  | 'startArrow'
  | 'endArrow'
  | 'colors'
  | 'lineWidths'
  | 'textPxs'
  | 'lineHeights'
  | 'lines'
  | 'orders'
  | 'hidden'
  | 'names'
  | 'definitions'
  | 'x0'
  | 'y0'
  | 'x1'
  | 'y1'
  | 'bends'
> & {
  x0: Float32Array;
  y0: Float32Array;
  x1: Float32Array;
  y1: Float32Array;
  bends: Float32Array;
};

// The columns of a snapshot of version 8, `count` arrows, `bendCount` bends and `textLength`
// bytes of texts, as views on its buffer: the float64 columns first, so each stays aligned
function wideColumnsOf(
  buffer: ArrayBuffer,
  count: number,
  bendCount: number,
  textLength: number,
): Omit<
  ArrowColumns,
  | 'groupOffsets'
  | 'groupIds'
  | 'startArrow'
  | 'endArrow'
  | 'colors'
  | 'lineWidths'
  | 'textPxs'
  | 'lineHeights'
  | 'lines'
  | 'orders'
  | 'hidden'
  | 'names'
  | 'definitions'
> {
  let offset = ARROWS_HEADER_BYTES;
  const take = <T>(make: (at: number) => T, bytes: number): T => {
    const view = make(offset);
    offset += bytes;
    return view;
  };

  return {
    x0: take((at) => new Float64Array(buffer, at, count), count * 8),
    y0: take((at) => new Float64Array(buffer, at, count), count * 8),
    x1: take((at) => new Float64Array(buffer, at, count), count * 8),
    y1: take((at) => new Float64Array(buffer, at, count), count * 8),
    bends: take((at) => new Float64Array(buffer, at, bendCount * 2), bendCount * BEND_BYTES),
    id: take((at) => new Uint32Array(buffer, at, count), count * 4),
    startBrick: take((at) => new Uint32Array(buffer, at, count), count * 4),
    endBrick: take((at) => new Uint32Array(buffer, at, count), count * 4),
    at0: take((at) => new Float32Array(buffer, at, count), count * 4),
    at1: take((at) => new Float32Array(buffer, at, count), count * 4),
    labelAt: take((at) => new Float32Array(buffer, at, count), count * 4),
    textOffsets: take((at) => new Uint32Array(buffer, at, count + 1), (count + 1) * 4),
    bendCounts: take((at) => new Uint8Array(buffer, at, count), count),
    flags: take((at) => new Uint8Array(buffer, at, count), count),
    styles: take((at) => new Uint8Array(buffer, at, count), count),
    heads: take((at) => new Uint8Array(buffer, at, count), count),
    textBytes: take((at) => new Uint8Array(buffer, at, textLength), textLength),
    bendFirsts: new Uint32Array(count),
    count,
  };
}

// The columns of a snapshot of versions 3 to 7, `count` arrows, `bendCount` bends and
// `textLength` bytes of texts, as views on its buffer; a snapshot before version 5 has no heads
// column (made here, to be filled from its flags)
function columnsOf(
  buffer: ArrayBuffer,
  count: number,
  bendCount: number,
  textLength: number,
  withHeads = true,
): NarrowColumns {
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
    bends: take((at) => new Float32Array(buffer, at, bendCount * 2), bendCount * V7_BEND_BYTES),
    bendCounts: take((at) => new Uint8Array(buffer, at, count), count),
    flags: take((at) => new Uint8Array(buffer, at, count), count),
    styles: take((at) => new Uint8Array(buffer, at, count), count),
    heads: withHeads
      ? take((at) => new Uint8Array(buffer, at, count), count)
      : new Uint8Array(count),
    textBytes: take((at) => new Uint8Array(buffer, at, textLength), textLength),
    bendFirsts: new Uint32Array(count),
    count,
  };
}

// The columns of a snapshot of version 2: no label, every arrow's text empty at the middle
function v2ColumnsOf(buffer: ArrayBuffer, count: number, bendCount: number): NarrowColumns {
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
    bends: take((at) => new Float32Array(buffer, at, bendCount * 2), bendCount * V7_BEND_BYTES),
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
): Pick<ArrowColumns, 'labelAt' | 'styles' | 'heads' | 'textOffsets' | 'textBytes'> {
  return {
    labelAt: new Float32Array(count).fill(LABEL_MIDDLE),
    styles: new Uint8Array(count).fill(ARROW_TEXT_SIZE),
    heads: new Uint8Array(count),
    textOffsets: new Uint32Array(count + 1),
    textBytes: new Uint8Array(0),
  };
}

// The columns of a snapshot of version 1: its offsets skipped, no bends
function v1ColumnsOf(buffer: ArrayBuffer, count: number): NarrowColumns {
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
