// What a layout says past the 32 bits of its packed number (docs/specs/layouts-without-limits.md,
// step 4): paddings by side, a gap between the lines, wrapping, where the children are packed, a
// grid's columns one by one, and what a child asks of the layout it is in (its own alignment, its
// least and largest sides, the columns and rows it takes); and what a child no layout places follows
// when its frame is given another size, its pins (docs/specs/inspector-looks.md, item 18); and how a
// frame scrolls in Play, from where, and what of it stays while it does
// (docs/specs/variables-and-prefabs.md, items 37 and 38).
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
 * What a child follows along an axis when its frame's side changes: its start (the left, the top),
 * its end, both (it stretches), its middle, or the frame's whole side (it is scaled with it).
 */
export type Pin = 'start' | 'end' | 'both' | 'centre' | 'scaled';

/** The pins, the default first. */
export const PINS: readonly Pin[] = ['start', 'end', 'both', 'centre', 'scaled'];

/** The ways a frame that clips scrolls in Play: up and down, across, or both. */
export type ScrollAxes = 'y' | 'x' | 'xy';

/** The scrolls, up and down first. */
export const SCROLLS: readonly ScrollAxes[] = ['y', 'x', 'xy'];

/**
 * What a child of a frame that scrolls does while the rest scrolls: it stays in place (a header, a
 * tab bar), or it scrolls until it meets the frame's edge and stays there.
 */
export type Stay = 'fixed' | 'sticky';

/** The stays. */
export const STAYS: readonly Stay[] = ['fixed', 'sticky'];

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
 *   - pins:        what a child no layout places follows of its frame, across then down; none: its
 *                  start both ways, as every brick of before
 *   - scroll:      the axes a frame that clips scrolls along in Play; none: it does not scroll
 *   - scrollX, scrollY: where its scroll starts, in board units from its top left; none: 0
 *   - stay:        what a child of a frame that scrolls does while it scrolls; none: it scrolls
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
  readonly pins?: readonly [Pin, Pin] | undefined;
  readonly scroll?: ScrollAxes | undefined;
  readonly scrollX?: number | undefined;
  readonly scrollY?: number | undefined;
  readonly stay?: Stay | undefined;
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

// Where a scroll starts, written after its axes: from 1, a start of 0 being left out
const STARTS = [
  ['sx', 'scrollX'],
  ['sy', 'scrollY'],
] as const;

/**
 * formatMore
 *
 * Args:    more: settings, each within its range
 * Returns: the text a brick holds for them, '' for none: the paddings, the wrapping and the columns'
 *          widths first, then the numbers in their fixed order, then the pins, then the scroll,
 *          where it starts and the stay; trailing shared columns, and a value that says nothing (a
 *          start, a span of 1, a scroll starting at 0), are left out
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

  if (more.pins?.some((pin) => pin !== 'start') === true) {
    words.push(`pins:${more.pins.join(',')}`);
  }

  if (more.scroll !== undefined) {
    words.push(`scroll:${more.scroll}`);
  }

  for (const [key, field] of STARTS) {
    const value = more[field];

    if (value !== undefined && value > 0) {
      words.push(`${key}:${value.toString()}`);
    }
  }

  if (more.stay !== undefined) {
    words.push(`stay:${more.stay}`);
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
    } else if (key === 'pins') {
      const pins = value.split(',').map((name) => PINS.find((pin) => pin === name));

      if (pins.length !== 2 || pins.includes(undefined)) {
        return undefined;
      }

      more.pins = pins as [Pin, Pin];
    } else if (key === 'scroll' || key === 'stay') {
      const named = (key === 'scroll' ? SCROLLS : STAYS).find((name) => name === value);

      if (named === undefined) {
        return undefined;
      }

      if (key === 'scroll') {
        more.scroll = named as ScrollAxes;
      } else {
        more.stay = named as Stay;
      }
    } else if (key === 'sx' || key === 'sy') {
      const start = whole(value, 1, MAX_BRICK_SIDE);

      if (start === undefined) {
        return undefined;
      }

      more[key === 'sx' ? 'scrollX' : 'scrollY'] = start;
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

/**
 * pinSide
 *
 * Args:
 *   - pin:       what a child follows along an axis
 *   - at, side:  its place from its frame's start, and its side, along that axis
 *   - was, now:  the frame's side before and after
 *   - hold:      `own`, the side the child has whatever its frame's, when it has one (a text's
 *                lines, an icon): it then moves and is not stretched; else its least and largest
 *
 * Returns: its place from the frame's start and its side, in the frame's new one
 * Purpose: one rule for the page and the server (docs/specs/inspector-looks.md, item 18). Given the
 *          place and the sides of before a whole change, it does not depend on the steps between
 */
export function pinSide(
  pin: Pin,
  at: number,
  side: number,
  was: number,
  now: number,
  hold: { own?: number | undefined; least: number; most: number },
): { at: number; side: number } {
  const ratio = was > 0 ? now / was : 1;
  const wanted = pin === 'both' ? side + now - was : pin === 'scaled' ? side * ratio : side;
  const stretches = pin === 'both' || pin === 'scaled';
  const next = hold.own ?? (stretches ? Math.max(hold.least, Math.min(hold.most, wanted)) : side);

  switch (pin) {
    case 'start':
    case 'both':
      return { at, side: next };
    case 'end':
      return { at: now - (was - at - side) - next, side: next };
    case 'centre':
      return { at: at + side / 2 + (now - was) / 2 - next / 2, side: next };
    case 'scaled':
      return { at: (at + side / 2) * ratio - next / 2, side: next };
  }
}
