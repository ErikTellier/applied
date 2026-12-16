// What a layout says past the 32 bits of its packed number (docs/specs/layouts-without-limits.md,
// step 4): paddings by side, a gap between the lines, wrapping, where the children are packed, a
// grid's columns one by one, and what a child asks of the layout it is in (its own alignment, its
// least and largest sides, the columns and rows it takes).
//
// A brick holds it as a short text, `layoutMore`, empty for every brick of before: words in a fixed
// order, each a key and its value ("pad:24,24,12,24 wrap:1 tracks:240,s,h"). One way to write each
// setting, so two bricks set alike hold the same text. Written once here and once in Rust
// (crates/applied-contracts/src/layout_more.rs), over the same fixtures (fixtures/layouts.json).
import { MAX_BRICK_SIDE } from './board.brick.js';

/** The largest gap or padding, in board units. */
export const MAX_SPACING = 2_000;

/** The most columns a grid may have, or a child take. */
export const MAX_GRID_COLUMNS = 100;

/** A column of a grid that shares what the others leave, and one as wide as its children. */
export const TRACK_SHARED = 0;
export const TRACK_HUG = -1;

/** Where the children are packed along the layout when there is room left: 0 is the start. */
export const JUSTIFY_START = 0;
export const JUSTIFY_MIDDLE = 1;
export const JUSTIFY_END = 2;
export const JUSTIFY_BETWEEN = 3;

/**
 * A child's own alignment across its layout: 0 as the frame says, then the frame's values. Fill
 * goes with a sizing of Fill on that side, which alone stretches the child; it says it was chosen.
 */
export const ALIGN_FRAME = 0;
export const ALIGN_START = 1;
export const ALIGN_MIDDLE = 2;
export const ALIGN_END = 3;
export const ALIGN_FILL = 4;

/**
 * LayoutMore
 *
 * Usage:  the settings read from the text, each left out when it is not set.
 * Fields:
 *   - gap:         a frame's gap past what its packed layout holds, in board units
 *   - lineGap:     the gap between a wrapping layout's lines or a grid's rows; none: the gap
 *   - padding:     the top, right, bottom and left paddings
 *   - wrap:        a Row goes to the next line when it is full, a Column to the next column
 *   - justify:     JUSTIFY_MIDDLE, JUSTIFY_END or JUSTIFY_BETWEEN
 *   - columns:     a grid's columns past what its packed layout holds, 1 to MAX_GRID_COLUMNS
 *   - tracks:      the width of each column: a width in board units, TRACK_SHARED or TRACK_HUG;
 *                  those not listed are shared
 *   - align:       a child's, ALIGN_START to ALIGN_FILL
 *   - minWidth to maxHeight: the least and the largest sides, of a frame or of a child
 *   - spanColumns, spanRows: the columns and rows of a grid a child takes, from 2
 */
export interface LayoutMore {
  readonly gap?: number | undefined;
  readonly lineGap?: number | undefined;
  readonly padding?: readonly [number, number, number, number] | undefined;
  readonly wrap?: boolean | undefined;
  readonly justify?: number | undefined;
  readonly columns?: number | undefined;
  readonly tracks?: readonly number[] | undefined;
  readonly align?: number | undefined;
  readonly minWidth?: number | undefined;
  readonly maxWidth?: number | undefined;
  readonly minHeight?: number | undefined;
  readonly maxHeight?: number | undefined;
  readonly spanColumns?: number | undefined;
  readonly spanRows?: number | undefined;
}

/** Nothing said past the packed layout: every brick of before. */
export const NO_MORE: LayoutMore = {};

// The keys in the order they are written, each with its field and the range of its value
const NUMBERS = [
  ['gap', 'gap', 0, MAX_SPACING],
  ['lines', 'lineGap', 0, MAX_SPACING],
  ['justify', 'justify', JUSTIFY_MIDDLE, JUSTIFY_BETWEEN],
  ['cols', 'columns', 1, MAX_GRID_COLUMNS],
  ['align', 'align', ALIGN_START, ALIGN_FILL],
  ['minw', 'minWidth', 1, MAX_BRICK_SIDE],
  ['maxw', 'maxWidth', 1, MAX_BRICK_SIDE],
  ['minh', 'minHeight', 1, MAX_BRICK_SIDE],
  ['maxh', 'maxHeight', 1, MAX_BRICK_SIDE],
  ['spanc', 'spanColumns', 2, MAX_GRID_COLUMNS],
  ['spanr', 'spanRows', 2, MAX_GRID_COLUMNS],
] as const;

/**
 * formatMore
 *
 * Args:    more: settings, each within its range
 * Returns: the text a brick holds for them, '' for none: the paddings, the wrapping and the columns'
 *          widths first, then the numbers in their fixed order; trailing shared columns, and a value
 *          that says nothing (a start, a span of 1), are left out
 */
export function formatMore(more: LayoutMore): string {
  const words: string[] = [];

  if (more.padding) {
    words.push(`pad:${more.padding.join(',')}`);
  }

  if (more.wrap === true) {
    words.push('wrap:1');
  }

  let tracks = more.tracks?.length ?? 0;

  while (tracks > 0 && more.tracks?.[tracks - 1] === TRACK_SHARED) {
    tracks -= 1;
  }

  if (tracks > 0) {
    const widths = (more.tracks ?? [])
      .slice(0, tracks)
      .map((track) =>
        track === TRACK_SHARED ? 's' : track === TRACK_HUG ? 'h' : track.toString(),
      );
    words.push(`tracks:${widths.join(',')}`);
  }

  for (const [key, field, least] of NUMBERS) {
    const value = more[field];

    if (value !== undefined && value >= least) {
      words.push(`${key}:${value.toString()}`);
    }
  }

  return words.join(' ');
}

// A whole number within a range, undefined for anything else
function whole(text: string, least: number, most: number): number | undefined {
  const value = /^\d{1,5}$/.test(text) ? Number(text) : -1;
  return value >= least && value <= most ? value : undefined;
}

// The numbers of a list, undefined when one is not `read`
function listed(
  text: string,
  read: (item: string) => number | undefined,
): readonly number[] | undefined {
  const items = text.split(',').map(read);
  return items.every((item): item is number => item !== undefined) ? items : undefined;
}

// The text's settings, undefined when a word of it is unknown or out of its range
function read(text: string): LayoutMore | undefined {
  const more: { -readonly [K in keyof LayoutMore]: LayoutMore[K] } = {};

  for (const word of text === '' ? [] : text.split(' ')) {
    const colon = word.indexOf(':');
    const key = word.slice(0, Math.max(colon, 0));
    const value = word.slice(colon + 1);

    if (key === 'wrap' && value === '1') {
      more.wrap = true;
    } else if (key === 'pad') {
      const sides = listed(value, (side) => whole(side, 0, MAX_SPACING));

      if (sides?.length !== 4) {
        return undefined;
      }

      more.padding = sides as unknown as readonly [number, number, number, number];
    } else if (key === 'tracks') {
      const tracks = listed(value, (track) =>
        track === 's' ? TRACK_SHARED : track === 'h' ? TRACK_HUG : whole(track, 1, MAX_BRICK_SIDE),
      );

      if (!tracks || tracks.length > MAX_GRID_COLUMNS) {
        return undefined;
      }

      more.tracks = tracks;
    } else {
      const found = NUMBERS.find(([name]) => name === key);
      const number = found && whole(value, found[2], found[3]);

      if (!found || number === undefined) {
        return undefined;
      }

      more[found[1]] = number;
    }
  }

  return more;
}

// The texts read last: a drag reads the same few at every frame
const READ = new Map<string, LayoutMore>();
const MOST_READ = 512;

/**
 * parseMore
 *
 * Args:    text: a brick's `layoutMore`, undefined or '' for none
 * Returns: its settings; NO_MORE for none, and for a text isLayoutMore refuses. The same object for
 *          the same text, not to be changed
 */
export function parseMore(text: string | undefined): LayoutMore {
  if (text === undefined || text === '') {
    return NO_MORE;
  }

  let more = READ.get(text);

  if (!more) {
    more = read(text) ?? NO_MORE;

    if (READ.size >= MOST_READ) {
      READ.clear();
    }

    READ.set(text, more);
  }

  return more;
}

/**
 * isLayoutMore
 *
 * Args:    value: anything
 * Returns: whether it is a text of settings as formatMore writes them: each known, within its
 *          range, once and in order
 */
export function isLayoutMore(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }

  const more = read(value);
  return more !== undefined && formatMore(more) === value;
}

/**
 * bounded
 *
 * Args:    value: a side, in board units; more: the settings of the brick it is the side of; axis:
 *          'width' or 'height'
 * Returns: the side within the least and the largest the brick may have along that axis, the least
 *          winning over a smaller largest
 */
export function bounded(value: number, more: LayoutMore, axis: 'width' | 'height'): number {
  const least = axis === 'width' ? more.minWidth : more.minHeight;
  const most = axis === 'width' ? more.maxWidth : more.maxHeight;

  return Math.max(least ?? -Infinity, Math.min(most ?? Infinity, value));
}
