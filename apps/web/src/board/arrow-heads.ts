// The heads an arrow's ends draw (docs/specs/arrow-heads-and-curves.md, Key functionality 1): their
// names and groups for the inspector, and their sizes in board units for a thin line, kept here
// once so that the store (where the line stops, how far a label keeps clear), the shader
// (board-arrows.ts, which draws the same numbers) and the inspector's icons (headShapes) agree.
// A head is drawn in a frame of its own: its tip at the anchor, `u` going back along the line,
// `v` across it.
import { BORDER_WIDTHS } from '@applied/contracts/brick';
import {
  ARROW_THICK,
  ARROW_THIN,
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
} from '@applied/contracts/arrow';

/** How much larger a thick line's heads are than a thin one's. */
const THICK_HEAD_SCALE = 1.25;

// The widths THICK_HEAD_SCALE was set for, in board units: the heads grow along this line
const THIN_WIDTH = BORDER_WIDTHS[ARROW_THIN];
const THICK_WIDTH = BORDER_WIDTHS[ARROW_THICK];

// How much the scale grows per unit of width past a thick line: twice the pace under it, as
// an open head's outline takes its inside from both sides (a triangle's closed at 12 otherwise)
const WIDE_HEAD_PACE = 0.35;

/**
 * headScale
 *
 * Args:    width: a line's width, in board units (strokeWidth)
 * Returns: its heads' scale: 1 for a thin line and under, THICK_HEAD_SCALE for a thick one, then
 *          growing faster, so that an open head stays open (docs/specs/arrow-free-values.md, Key
 *          functionality 2). Every head has it, so that a hollow head is as large as its filled one
 */
export function headScale(width: number): number {
  if (width > THICK_WIDTH) {
    return THICK_HEAD_SCALE + (width - THICK_WIDTH) * WIDE_HEAD_PACE;
  }

  const steps = (width - THIN_WIDTH) / (THICK_WIDTH - THIN_WIDTH);
  return Math.max(1, 1 + steps * (THICK_HEAD_SCALE - 1));
}

/** The two small heads of a database's relation (docs/specs/database-diagram.md, step DB6): many rows, a
 * crow's foot, and one, a bar. Drawn alone, never kept: what is kept is HEAD_MANY and HEAD_ONE. */
export const SMALL_MANY = 14;
export const SMALL_ONE = 15;

/** Where the line stops under each head, from the anchor, thin: at a filled or hollow head's
 * back (never inside it); at the anchor under a stroke head, or at a compound head's circle's
 * back, the head drawing the line from there on itself. */
export const HEAD_BACK: readonly number[] = [
  0, 10, 0, 15, 20, 20, 10, 10, 0, 0, 0, 25, 0, 29, 0, 0,
];

/** How far each head reaches back from the anchor, thin: a label keeps clear of it, the shader's
 * quad covers it. */
export const HEAD_REACH: readonly number[] = [
  0, 12, 11, 15, 20, 20, 10, 10, 7, 14, 14, 25, 18, 29, 8, 6,
];

/** How far each head reaches across the line on each side, thin: the hit test of a wide line's. */
export const HEAD_HALF: readonly number[] = [0, 5.5, 6, 7, 6, 6, 5, 5, 7, 9, 7, 7, 9, 9, 4.5, 4];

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
