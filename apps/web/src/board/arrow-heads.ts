// The heads an arrow's ends draw (docs/specs/arrow-heads-and-curves.md, Key functionality 1): their
// names and groups for the inspector, and their sizes in board units for a thin line, kept here
// once so that the store (where the line stops, how far a label keeps clear), the shader
// (board-arrows.ts, which draws the same numbers) and the inspector's icons (headShapes) agree.
// A head is drawn in a frame of its own: its tip at the anchor, `u` going back along the line,
// `v` across it. A Database page's relations draw pills instead (the end of this file).
import {
  HEAD_ARROW,
  HEAD_BAR,
  HEAD_CIRCLE,
  HEAD_DIAMOND,
  HEAD_DOT,
  HEAD_MANY,
  HEAD_NONE,
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_OPEN_ARROW,
  HEAD_OPEN_DIAMOND,
  HEAD_TRIANGLE,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  ARROW_THICK,
} from '@applied/contracts/arrow';

/** How much larger a thick line's heads are than a thin one's. */
export const THICK_HEAD_SCALE = 1.25;

/**
 * headScale
 *
 * Args:    width: an arrow's (ARROW_THIN or ARROW_THICK)
 * Returns: its heads' scale: 1, or THICK_HEAD_SCALE
 */
export function headScale(width: number): number {
  return width === ARROW_THICK ? THICK_HEAD_SCALE : 1;
}

/** Where the line stops under each head, from the anchor, thin: at a filled or hollow head's
 * back (never inside it); at the anchor under a stroke head, or at a compound head's circle's
 * back, the head drawing the line from there on itself. */
export const HEAD_BACK: readonly number[] = [
  0, 10, 0, 15, 20, 20, 10, 10, 0, 0, 0, 25, 0, 29, 0, 0, 0, 0,
];

/** How far each head reaches back from the anchor, thin: a label keeps clear of it, the shader's
 * quad covers it (a pill's quad is its own square, beside the line). */
export const HEAD_REACH: readonly number[] = [
  0, 12, 11, 15, 20, 20, 10, 10, 7, 14, 14, 25, 18, 29, 24, 24, 24, 24,
];

/** How far any head reaches across the line on each side, thin (the crow's foot's half width). */
export const HEAD_ACROSS = 9;

/** The heads' names, by kind. */
export const HEAD_NAMES: readonly string[] = [
  'None',
  'Arrow',
  'Open arrow',
  'Triangle',
  'Diamond',
  'Open diamond',
  'Dot',
  'Circle',
  'Bar',
  'Many',
  'One',
  'Zero or one',
  'One or many',
  'Zero or many',
];

/** The heads in the picker's groups, in order (None first, alone). */
export const HEAD_GROUPS: readonly { name: string; heads: readonly number[] }[] = [
  { name: '', heads: [HEAD_NONE] },
  { name: 'Arrows', heads: [HEAD_ARROW, HEAD_OPEN_ARROW, HEAD_TRIANGLE] },
  {
    name: 'Shapes',
    heads: [HEAD_DIAMOND, HEAD_OPEN_DIAMOND, HEAD_DOT, HEAD_CIRCLE, HEAD_BAR],
  },
  {
    name: 'Data model',
    heads: [HEAD_MANY, HEAD_ONE, HEAD_ZERO_OR_ONE, HEAD_ONE_OR_MANY, HEAD_ZERO_OR_MANY],
  },
];

/**
 * HeadShape
 *
 * Usage:  a part of a head in its own frame (u back from the tip, v across), thin: a polygon
 * (filled, or stroked with the line's width), a circle (centre on the line, radius), or a stroke.
 */
export type HeadShape =
  | { kind: 'polygon'; points: readonly number[]; filled: boolean }
  | { kind: 'circle'; u: number; radius: number; filled: boolean }
  | { kind: 'stroke'; points: readonly number[] };

// A bar across the line at u, 14 long
const bar = (u: number): HeadShape => ({ kind: 'stroke', points: [u, -7, u, 7] });
// The crow's foot: prongs from 14 back on the line to the anchor, 18 wide there
const crowsFoot: HeadShape = { kind: 'stroke', points: [0, -9, 14, 0, 0, 9] };
const crowsMiddle: HeadShape = { kind: 'stroke', points: [0, 0, 14, 0] };
// A hollow circle 10 across centred at u, and the line from the anchor to it
const ring = (u: number): HeadShape[] => [
  { kind: 'circle', u, radius: 5, filled: false },
  { kind: 'stroke', points: [0, 0, u - 5, 0] },
];

/**
 * headShapes
 *
 * Args:    head: a head's kind
 * Returns: its parts, thin, as the shader draws them (the inspector's icons draw these)
 */
export function headShapes(head: number): HeadShape[] {
  switch (head) {
    case HEAD_ARROW:
      return [{ kind: 'polygon', points: [0, 0, 12, -5.5, 12, 5.5], filled: true }];
    case HEAD_OPEN_ARROW:
      return [{ kind: 'stroke', points: [11, -6, 0, 0, 11, 6] }];
    case HEAD_TRIANGLE:
      return [{ kind: 'polygon', points: [0, 0, 15, -7, 15, 7], filled: false }];
    case HEAD_DIAMOND:
    case HEAD_OPEN_DIAMOND:
      return [
        {
          kind: 'polygon',
          points: [0, 0, 10, -6, 20, 0, 10, 6],
          filled: head === HEAD_DIAMOND,
        },
      ];
    case HEAD_DOT:
    case HEAD_CIRCLE:
      return [{ kind: 'circle', u: 5, radius: 5, filled: head === HEAD_DOT }];
    case HEAD_BAR:
      return [bar(6)];
    case HEAD_MANY:
      return [crowsFoot, crowsMiddle];
    case HEAD_ONE:
      return [bar(8), bar(14)];
    case HEAD_ZERO_OR_ONE:
      return [bar(8), ...ring(20)];
    case HEAD_ONE_OR_MANY:
      return [crowsFoot, crowsMiddle, bar(18)];
    case HEAD_ZERO_OR_MANY:
      return [crowsFoot, ...ring(24)];
    default:
      return [];
  }
}

// A relation's pills on a Database page (docs/specs/database-tables.md, item 9): drawn kinds of
// head, never stored. A relation keeps its cardinality heads (HEAD_ONE, HEAD_ONE_OR_MANY…), so a
// relation saved before, or copied to another page, keeps its meaning; on a Database page the
// arrows' store draws each as the pill it stands for, `1` or `N`, its border dashed when the
// relation is optional. Their numbers follow the stored kinds' so one list of sizes serves both.

/** The pill saying `1`, and the one saying `N`; then the same with a dashed border. */
export const HEAD_PILL_ONE = 14;
export const HEAD_PILL_MANY = 15;
export const HEAD_PILL_ONE_OPTIONAL = 16;
export const HEAD_PILL_MANY_OPTIONAL = 17;

/** A pill's side, how far out of the table its middle is along the line, how far above the
 * line, and its corners' radius, in board units (workbench's `PILL_SIZE`, `PILL_OFFSET`). */
export const PILL_SIZE = 16;
export const PILL_OUT = 16;
export const PILL_ABOVE = 12;
export const PILL_RADIUS = 4;

/** A relation's line: its width and its corners' radius on a Database page. */
export const RELATION_WIDTH = 1.5;
export const RELATION_RADIUS = 10;

/**
 * isMany
 *
 * Args:    head: a stored head's kind
 * Returns: whether it says many (a crow's foot): its pill says `N`
 */
export function isMany(head: number): boolean {
  return head === HEAD_MANY || head === HEAD_ONE_OR_MANY || head === HEAD_ZERO_OR_MANY;
}

/**
 * pillOf
 *
 * Args:    head: a relation's end's stored head; optional: whether its border is dashed
 * Returns: the pill drawn there: `N` for a head that says many, `1` for any other, none for
 *          HEAD_NONE (an end its author left bare)
 */
export function pillOf(head: number, optional: boolean): number {
  if (head === HEAD_NONE) {
    return HEAD_NONE;
  }

  if (isMany(head)) {
    return optional ? HEAD_PILL_MANY_OPTIONAL : HEAD_PILL_MANY;
  }

  return optional ? HEAD_PILL_ONE_OPTIONAL : HEAD_PILL_ONE;
}

/**
 * isPill
 *
 * Args:    head: a drawn head's kind
 * Returns: whether it is one of a relation's pills
 */
export function isPill(head: number): boolean {
  return head >= HEAD_PILL_ONE && head <= HEAD_PILL_MANY_OPTIONAL;
}
