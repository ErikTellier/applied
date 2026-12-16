// What a brick's look says past its columns (docs/specs/inspector-looks.md): the fills over its first
// one, its corners one by one, the sides its border is drawn on, its flip, its picture's crop, its
// whole opacity, the effects past its first shadow, and its text's spacing, case, place and lines.
//
// A brick holds it as a short text, `styleMore`, empty for every brick of before: words in a fixed
// order, each a key and its value ("fills:l,90,0,12,100,100,40,100 corners:24,24,0,0 sides:b"). One
// way to write each look, so two bricks that look alike hold the same text. What a column holds
// stays there and comes first: the colour then the picture under the fills, the shadow under the
// effects, so a change of `fill` or `shadow` alone keeps its meaning. Written once here and once in
// Rust (crates/applied-contracts/src/style_more.rs), over the same fixtures (fixtures/styles.json).
//
// A colour is a paint id (docs/specs/free-values.md): under FIRST_BOARD_COLOR, one of the theme's, a
// fill's and a stop's read in BRICK_FILLS as `fill` is, an effect's in BRICK_COLORS as `shadow`'s is.
import { MAX_PAINT } from './board.brick.js';

/** The longest text, in characters. */
export const MAX_STYLE_MORE = 1_000;

/** The most fills listed, and the most effects. */
export const MAX_FILLS = 4;
export const MAX_EFFECTS = 4;

/** The fewest and the most stops of a gradient. */
export const MIN_STOPS = 2;
export const MAX_STOPS = 6;

/** The largest corner, in board units. */
export const MAX_CORNER = 2_000;

/** The largest zoom of a picture in its box, in percent: 100 covers the box. */
export const MAX_CROP_ZOOM = 800;

/** A crop's place: 0 shows the picture's start, CROP_PLACES its end, the middle is today's. */
export const CROP_PLACES = 1_000;

/** The ranges of an effect's values, in board units. */
export const MIN_EFFECT_OFFSET = -64;
export const MAX_EFFECT_OFFSET = 63;
export const MAX_EFFECT_BLUR = 64;
export const MIN_SPREAD = -32;
export const MAX_SPREAD = 64;

/** The ranges of a text's letter spacing, in percent of its size, and of its lines at most. */
export const MIN_SPACING = -10;
export const MAX_LETTER_SPACING = 50;
export const MAX_LINES = 20;

/** The sides a border may be drawn on, as bits, and all of them: today's border. */
export const SIDE_TOP = 1;
export const SIDE_RIGHT = 2;
export const SIDE_BOTTOM = 4;
export const SIDE_LEFT = 8;
export const ALL_SIDES = 15;

/** The flips, as bits: left to right, top to bottom. */
export const FLIP_ACROSS = 1;
export const FLIP_DOWN = 2;

/** GradientStop: its place and its opacity in percent, its colour a paint id. */
export interface GradientStop {
  readonly place: number;
  readonly color: number;
  readonly opacity: number;
}

/**
 * Fill
 *
 * Usage:  a fill over the brick's first: a colour, a gradient of MIN_STOPS to MAX_STOPS stops in
 *         their places' order, its angle in degrees (0 upwards, clockwise), or the brick's own
 *         picture drawn there rather than under the list. Hidden, it is kept and not drawn.
 */
export type Fill = { readonly hidden?: boolean | undefined } & (
  | { readonly kind: 'colour'; readonly color: number; readonly opacity: number }
  | { readonly kind: 'linear'; readonly angle: number; readonly stops: readonly GradientStop[] }
  | { readonly kind: 'radial'; readonly stops: readonly GradientStop[] }
  | { readonly kind: 'picture'; readonly opacity: number }
);

/**
 * Effect
 *
 * Usage:  an effect over the brick's first shadow: a drop or an inner shadow, in board units, its
 *         colour a paint id and its opacity in percent; the blur of the box; the blur of what lies
 *         behind it. One blur of each kind at most. Hidden, it is kept and not drawn.
 */
export type Effect = { readonly hidden?: boolean | undefined } & (
  | {
      readonly kind: 'drop' | 'inner';
      readonly x: number;
      readonly y: number;
      readonly blur: number;
      readonly spread: number;
      readonly color: number;
      readonly opacity: number;
    }
  | { readonly kind: 'layer' | 'background'; readonly blur: number }
);

/** A crop: where the picture stands along each axis, 0 to CROP_PLACES, and its zoom in percent. */
export interface Crop {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

export type TextCase = 'upper' | 'lower' | 'title';
export type VerticalAlign = 'top' | 'middle' | 'bottom';

/**
 * StyleMore
 *
 * Usage:  the settings read from the text, each left out when it is not set.
 * Fields:
 *   - fills:    over the brick's colour and picture, from the lowest to the highest
 *   - corners:  the top left, top right, bottom right and bottom left radii; none: the look's one
 *   - sides:    the border's, as SIDE_ bits, 1 to ALL_SIDES - 1; none: all of them
 *   - flip:     FLIP_ bits, 1 to 3
 *   - crop:     its picture's
 *   - opacity:  the whole object's, in percent, 0 to 99; none: 100
 *   - effects:  over the brick's shadow, from the lowest to the highest
 *   - spacing:  its letters', in percent of the text's size, never 0
 *   - case:     how its text is drawn; none: as typed
 *   - vertical: its text's place; none: its shape's
 *   - lines:    the most its text is drawn on, 1 to MAX_LINES; none: all
 */
export interface StyleMore {
  readonly fills?: readonly Fill[] | undefined;
  readonly corners?: readonly [number, number, number, number] | undefined;
  readonly sides?: number | undefined;
  readonly flip?: number | undefined;
  readonly crop?: Crop | undefined;
  readonly opacity?: number | undefined;
  readonly effects?: readonly Effect[] | undefined;
  readonly spacing?: number | undefined;
  readonly case?: TextCase | undefined;
  readonly vertical?: VerticalAlign | undefined;
  readonly lines?: number | undefined;
}

/** Nothing said past the columns: every brick of before. */
export const NO_STYLE: StyleMore = {};

const CASES: readonly TextCase[] = ['upper', 'lower', 'title'];
const VERTICALS: readonly VerticalAlign[] = ['top', 'middle', 'bottom'];
const SIDE_LETTERS = 'trbl';
const FLIP_LETTERS = 'hv';

// The letters of the bits set, in their order
const lettersOf = (bits: number, letters: string): string =>
  Array.from(letters)
    .filter((_, i) => (bits & (1 << i)) !== 0)
    .join('');

const stopsText = (stops: readonly GradientStop[]): string =>
  stops.map((stop) => [stop.place, stop.color, stop.opacity].join(',')).join(',');

function fillText(fill: Fill): string {
  const hidden = fill.hidden === true ? '-' : '';

  switch (fill.kind) {
    case 'colour':
      return `${hidden}c,${fill.color.toString()},${fill.opacity.toString()}`;
    case 'linear':
      return `${hidden}l,${fill.angle.toString()},${stopsText(fill.stops)}`;
    case 'radial':
      return `${hidden}r,${stopsText(fill.stops)}`;
    case 'picture':
      return `${hidden}p,${fill.opacity.toString()}`;
  }
}

function effectText(effect: Effect): string {
  const hidden = effect.hidden === true ? '-' : '';

  if (effect.kind === 'drop' || effect.kind === 'inner') {
    const { x, y, blur, spread, color, opacity } = effect;
    const values = [x, y, blur, spread, color, opacity].join(',');
    return `${hidden}${effect.kind === 'drop' ? 'd' : 'i'},${values}`;
  }

  return `${hidden}${effect.kind === 'layer' ? 'l' : 'b'},${effect.blur.toString()}`;
}

/**
 * formatStyle
 *
 * Args:    style: settings, each within its range
 * Returns: the text a brick holds for them, '' for none, in a fixed order; a value that says
 *          nothing (an empty list, all the sides, an opacity of 100, a spacing of 0, the picture
 *          covering its box from its middle) is left out
 */
export function formatStyle(style: StyleMore): string {
  const words: string[] = [];
  const { corners, sides, flip, crop, opacity, spacing, lines } = style;

  if (style.fills && style.fills.length > 0) {
    words.push(`fills:${style.fills.map(fillText).join(';')}`);
  }

  if (corners) {
    words.push(`corners:${corners.join(',')}`);
  }

  if (sides !== undefined && sides !== ALL_SIDES) {
    words.push(`sides:${lettersOf(sides, SIDE_LETTERS)}`);
  }

  if (flip !== undefined && flip !== 0) {
    words.push(`flip:${lettersOf(flip, FLIP_LETTERS)}`);
  }

  if (crop && (crop.zoom !== 100 || crop.x !== CROP_PLACES / 2 || crop.y !== CROP_PLACES / 2)) {
    words.push(`crop:${[crop.x, crop.y, crop.zoom].join(',')}`);
  }

  if (opacity !== undefined && opacity !== 100) {
    words.push(`opacity:${opacity.toString()}`);
  }

  if (style.effects && style.effects.length > 0) {
    words.push(`effects:${style.effects.map(effectText).join(';')}`);
  }

  if (spacing !== undefined && spacing !== 0) {
    words.push(`spacing:${spacing.toString()}`);
  }

  if (style.case) {
    words.push(`case:${style.case}`);
  }

  if (style.vertical) {
    words.push(`valign:${style.vertical}`);
  }

  if (lines !== undefined) {
    words.push(`lines:${lines.toString()}`);
  }

  return words.join(' ');
}

type Range = readonly [number, number];

const PERCENT: Range = [0, 100];
const PAINT: Range = [0, MAX_PAINT];
const OFFSET: Range = [MIN_EFFECT_OFFSET, MAX_EFFECT_OFFSET];
const BLUR: Range = [0, MAX_EFFECT_BLUR];
const STOP = [PERCENT, PAINT, PERCENT];
const SHADE = [OFFSET, OFFSET, BLUR, [MIN_SPREAD, MAX_SPREAD], PAINT, PERCENT] as const;
const CORNERS = [0, 1, 2, 3].map((): Range => [0, MAX_CORNER]);
const CROP: readonly Range[] = [
  [0, CROP_PLACES],
  [0, CROP_PLACES],
  [100, MAX_CROP_ZOOM],
];

// As many whole numbers as ranges, four digits at most, each within its own; undefined otherwise
function numbers(items: readonly string[], ranges: readonly Range[]): number[] | undefined {
  if (items.length !== ranges.length) {
    return undefined;
  }

  const values = items.map((item) => (/^-?\d{1,4}$/.test(item) ? Number(item) : NaN));
  const within = ranges.every(([least, most], i) => {
    const value = values[i] ?? NaN;
    return value >= least && value <= most;
  });

  return within ? values : undefined;
}

// One whole number within a range
const numberOf = (text: string, range: Range): number | undefined => numbers([text], [range])?.[0];

function readStops(items: readonly string[]): GradientStop[] | undefined {
  const count = items.length / 3;

  if (!Number.isInteger(count) || count < MIN_STOPS || count > MAX_STOPS) {
    return undefined;
  }

  const stops: GradientStop[] = [];

  for (let i = 0; i < count; i++) {
    const values = numbers(items.slice(i * 3, i * 3 + 3), STOP);

    if (!values) {
      return undefined;
    }

    const [place, color, opacity] = values as [number, number, number];

    // In their places' order
    if (place < (stops[i - 1]?.place ?? 0)) {
      return undefined;
    }

    stops.push({ place, color, opacity });
  }

  return stops;
}

// A list's item: whether it is hidden, its kind's letter and its values
function itemOf(text: string): { hidden: { hidden?: true }; kind: string; items: string[] } {
  const hidden = text.startsWith('-');
  const [kind = '', ...items] = text.slice(hidden ? 1 : 0).split(',');
  return { hidden: hidden ? { hidden: true } : {}, kind, items };
}

function readFill(text: string): Fill | undefined {
  const { hidden, kind, items } = itemOf(text);

  switch (kind) {
    case 'c': {
      const values = numbers(items, [PAINT, PERCENT]) as [number, number] | undefined;
      return values && { kind: 'colour', color: values[0], opacity: values[1], ...hidden };
    }
    case 'p': {
      const values = numbers(items, [PERCENT]) as [number] | undefined;
      return values && { kind: 'picture', opacity: values[0], ...hidden };
    }
    case 'l': {
      const angle = numberOf(items[0] ?? '', [0, 359]);
      const stops = readStops(items.slice(1));
      return angle === undefined || !stops
        ? undefined
        : { kind: 'linear', angle, stops, ...hidden };
    }
    case 'r': {
      const stops = readStops(items);
      return stops && { kind: 'radial', stops, ...hidden };
    }
    default:
      return undefined;
  }
}

function readEffect(text: string): Effect | undefined {
  const { hidden, kind, items } = itemOf(text);

  if (kind === 'l' || kind === 'b') {
    const values = numbers(items, [BLUR]) as [number] | undefined;
    return values && { kind: kind === 'l' ? 'layer' : 'background', blur: values[0], ...hidden };
  }

  const values = kind === 'd' || kind === 'i' ? numbers(items, SHADE) : undefined;

  if (!values) {
    return undefined;
  }

  const [x, y, blur, spread, color, opacity] = values as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  return { kind: kind === 'd' ? 'drop' : 'inner', x, y, blur, spread, color, opacity, ...hidden };
}

// A list's items, undefined when it has more than `most`, when one is not read, or when one of the
// kinds of `once` is there twice
function listOf<T extends { readonly kind: string }>(
  text: string,
  most: number,
  readItem: (item: string) => T | undefined,
  once: readonly string[],
): T[] | undefined {
  const items = text.split(';').map(readItem);
  const known = items.filter((item) => item !== undefined);

  return known.length === items.length &&
    items.length <= most &&
    once.every((kind) => known.filter((item) => item.kind === kind).length <= 1)
    ? known
    : undefined;
}

// The bits of letters, undefined for no letter and for one that is not of them
function bitsOf(text: string, letters: string): number | undefined {
  const known = Array.from(text).every((letter) => letters.includes(letter));
  const bits = Array.from(text).reduce((all, letter) => all | (1 << letters.indexOf(letter)), 0);
  return known && bits !== 0 ? bits : undefined;
}

function cropOf(text: string): Crop | undefined {
  const values = numbers(text.split(','), CROP) as [number, number, number] | undefined;
  return values && { x: values[0], y: values[1], zoom: values[2] };
}

// How each word's value is read, undefined for one that is not it
const WORDS: Readonly<Record<string, (value: string) => StyleMore>> = {
  fills: (value) => ({ fills: listOf(value, MAX_FILLS, readFill, ['picture']) }),
  corners: (value) => ({
    corners: numbers(value.split(','), CORNERS) as [number, number, number, number] | undefined,
  }),
  sides: (value) => ({ sides: bitsOf(value, SIDE_LETTERS) }),
  flip: (value) => ({ flip: bitsOf(value, FLIP_LETTERS) }),
  crop: (value) => ({ crop: cropOf(value) }),
  opacity: (value) => ({ opacity: numberOf(value, PERCENT) }),
  effects: (value) => ({
    effects: listOf(value, MAX_EFFECTS, readEffect, ['layer', 'background']),
  }),
  spacing: (value) => ({ spacing: numberOf(value, [MIN_SPACING, MAX_LETTER_SPACING]) }),
  case: (value) => ({ case: CASES.find((one) => one === value) }),
  valign: (value) => ({ vertical: VERTICALS.find((one) => one === value) }),
  lines: (value) => ({ lines: numberOf(value, [1, MAX_LINES]) }),
};

// The text's settings, undefined when a word of it is unknown or out of its range
function read(text: string): StyleMore | undefined {
  const style: StyleMore = {};

  for (const word of text === '' ? [] : text.split(' ')) {
    const colon = word.indexOf(':');
    const key = word.slice(0, Math.max(colon, 0));
    const found = Object.hasOwn(WORDS, key) ? WORDS[key]?.(word.slice(colon + 1)) : undefined;

    if (!found || Object.values(found)[0] === undefined) {
      return undefined;
    }

    Object.assign(style, found);
  }

  return style;
}

// The texts read last: a view draws the same few at every frame
const READ = new Map<string, StyleMore>();
const MOST_READ = 2_048;

/**
 * parseStyle
 *
 * Args:    text: a brick's `styleMore`, undefined or '' for none
 * Returns: its settings; NO_STYLE for none, and for a text isStyleMore refuses. The same object for
 *          the same text, not to be changed
 */
export function parseStyle(text: string | undefined): StyleMore {
  if (text === undefined || text === '') {
    return NO_STYLE;
  }

  let style = READ.get(text);

  if (!style) {
    style = read(text) ?? NO_STYLE;

    if (READ.size >= MOST_READ) {
      READ.clear();
    }

    READ.set(text, style);
  }

  return style;
}

/**
 * isStyleMore
 *
 * Args:    value: anything
 * Returns: whether it is a text of settings as formatStyle writes them: each known, within its
 *          range, once and in order, MAX_STYLE_MORE characters at most
 */
export function isStyleMore(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > MAX_STYLE_MORE) {
    return false;
  }

  const style = read(value);
  return style !== undefined && formatStyle(style) === value;
}
