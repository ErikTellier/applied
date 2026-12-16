// The fills of a box as one list (docs/specs/inspector-looks.md, items 1 to 3), over the two places
// that hold them: the first colour and the picture in the brick's columns, the others in its
// `styleMore`. The inspector shows, hides, orders and removes the items of the list; writeFills puts
// them back where they go, the first in the columns whenever it can be, so that a box with one colour
// stays as it always was and a change of `fill` alone keeps its meaning. Pure functions.
import {
  hasImageFill,
  MAX_IMAGE_FIT,
  NO_IMAGE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { freeLookOf, lookRule, NO_LOOK, packFreeLook } from '@applied/contracts/look';
import {
  MAX_FILLS,
  MAX_STOPS,
  MIN_STOPS,
  parseStyle,
  type Fill,
  type GradientStop,
  type StyleMore,
} from '@applied/contracts/style-more';
import type { Restyle } from './style-edits.js';

/** A gradient: the two kinds with stops. */
export type Gradient = Extract<Fill, { stops: readonly GradientStop[] }>;

/**
 * isGradient
 *
 * Args:    fill: a fill
 * Returns: whether it has stops
 */
export const isGradient = (fill: Fill): fill is Gradient =>
  fill.kind === 'linear' || fill.kind === 'radial';

// The shapes that take fills: those whose one may be seen through (lookRule)
const FILLED: ReadonlySet<number> = new Set([
  SHAPE_RECTANGLE,
  SHAPE_ELLIPSE,
  SHAPE_DIAMOND,
  SHAPE_NOTE,
  SHAPE_FRAME,
]);

// The fields the fills are read from and written to
type Filled = Pick<BrickFields, 'shape' | 'fill' | 'image' | 'look'>;

/**
 * readFills
 *
 * Args:    fields: a box's; style: its settings past the columns
 * Returns: its fills from the lowest to the highest: its colour unless it is seen through whole, its
 *          picture unless the list says where it lies, then the list's
 */
export function readFills(fields: Filled, style: StyleMore): Fill[] {
  const { opacity } = freeLookOf(fields.look ?? NO_LOOK);
  const listed = style.fills ?? [];
  const drawn = opacity > 0 && FILLED.has(fields.shape);
  const base: Fill[] = drawn ? [{ kind: 'colour', color: fields.fill, opacity }] : [];

  if (
    drawn &&
    hasImageFill(fields.shape) &&
    fields.image !== NO_IMAGE &&
    !listed.some((fill) => fill.kind === 'picture')
  ) {
    base.push({ kind: 'picture', opacity });
  }

  return [...base, ...listed];
}

/**
 * writeFills
 *
 * Args:    fields, style: a box's; fills: the list it takes, from the lowest to the highest
 * Returns: its settings and its columns for that list: the first colour in the columns when it is
 *          drawn, the picture too when it lies right over it as clear as it; else the colour seen
 *          through whole, and everything in the list. Undefined when the list is too long, or when
 *          the box cannot be seen through
 */
export function writeFills(
  fields: Filled,
  style: StyleMore,
  fills: readonly Fill[],
): { style: StyleMore; fields: Partial<BrickFields> } | undefined {
  const [first, second] = fills;
  const held = first?.kind === 'colour' && first.hidden !== true && first.opacity > 0;
  // One colour seen through whole is no fill: its row goes, as it always did
  const none =
    fills.length === 1 && first?.kind === 'colour' && first.hidden !== true && first.opacity === 0;
  const under =
    held &&
    second?.kind === 'picture' &&
    second.hidden !== true &&
    second.opacity === first.opacity;
  const listed = none ? [] : fills.slice(held ? (under ? 2 : 1) : 0);
  const now = fields.look ?? NO_LOOK;
  const look = packFreeLook({ ...freeLookOf(now), opacity: held ? first.opacity : 0 });

  if (listed.length > MAX_FILLS || lookRule(fields.shape, look) !== undefined) {
    return undefined;
  }

  const changed: Partial<BrickFields> = look === now ? {} : { look };

  if ((held || none) && first.color !== fields.fill) {
    changed.fill = first.color;
  }

  if (fields.image !== NO_IMAGE && hasImageFill(fields.shape) && !hasPicture(fills)) {
    changed.image = NO_IMAGE;
    changed.imageFit = 0;
  }

  return {
    style: { ...style, fills: listed.length === 0 ? undefined : listed },
    fields: changed,
  };
}

const hasPicture = (fills: readonly Fill[]): boolean =>
  fills.some((fill) => fill.kind === 'picture');

/**
 * fillsChanged
 *
 * Args:    change: gives the list a box takes from the one it has
 * Returns: the change of a look that writes it, for the boxes it can be written to
 */
export const fillsChanged =
  (change: (fills: readonly Fill[]) => readonly Fill[]): Restyle =>
  (style, fields) =>
    writeFills(fields, style, change(readFills(fields, style)));

/**
 * fillAdded
 *
 * Args:    fills: a box's
 * Returns: the fill "+" lays over them: the grey of the theme, seen through so that what lies under
 *          stays in sight; opaque when it is the first
 */
export const fillAdded = (fills: readonly Fill[]): Fill => ({
  kind: 'colour',
  color: 1,
  opacity: fills.length === 0 ? 100 : 50,
});

/**
 * pictureOver
 *
 * Args:    fields: a box's that a picture now fills
 * Returns: its `styleMore` once the picture is seen: added over its fills when they would hide it, or
 *          when its colour is seen through whole; undefined when nothing has to change
 */
export function pictureOver(fields: BrickFields): StyleMore | undefined {
  const style = parseStyle(fields.styleMore);
  const fills = style.fills ?? [];
  const drawn = freeLookOf(fields.look ?? NO_LOOK).opacity > 0;

  return hasPicture(fills) ||
    (fills.length === 0 && drawn) ||
    fields.image !== NO_IMAGE ||
    fills.length >= MAX_FILLS
    ? undefined
    : { ...style, fills: [...fills, { kind: 'picture', opacity: 100 }] };
}

/** The kinds a fill's popover offers as icons. */
export type PaintedKind = 'colour' | 'linear' | 'radial';

/**
 * asKind
 *
 * Args:    fill: a fill; kind: the kind it takes
 * Returns: it as that kind, keeping what the two share: a gradient's stops, from one kind of gradient
 *          to the other; its first stop's colour, for a colour; a colour fading out, for a gradient
 */
export function asKind(fill: Fill, kind: PaintedKind): Fill {
  const hidden = fill.hidden === true ? { hidden: true } : {};

  if (fill.kind === kind) {
    return fill;
  }

  if (kind === 'colour') {
    const first = isGradient(fill) ? fill.stops[0] : undefined;
    return {
      kind,
      color: first?.color ?? 0,
      opacity: first?.opacity ?? (fill.kind === 'picture' ? fill.opacity : 100),
      ...hidden,
    };
  }

  const color = fill.kind === 'colour' ? fill.color : 0;
  const opacity = isGradient(fill) ? 100 : fill.opacity;
  const stops = isGradient(fill)
    ? fill.stops
    : [
        { place: 0, color, opacity },
        { place: 100, color, opacity: 0 },
      ];

  return kind === 'linear' ? { kind, angle: 180, stops, ...hidden } : { kind, stops, ...hidden };
}

/**
 * opacityOf, withOpacity
 *
 * Args:    fill: a fill; percent: an opacity
 * Returns: the one its row reads, a gradient's being its clearest-cut stop's; and the fill at that
 *          one, a gradient's stops keeping their shares
 */
export const opacityOf = (fill: Fill): number =>
  isGradient(fill) ? Math.max(...fill.stops.map((stop) => stop.opacity)) : fill.opacity;

export function withOpacity(fill: Fill, percent: number): Fill {
  if (!isGradient(fill)) {
    return { ...fill, opacity: percent };
  }

  const most = opacityOf(fill);
  return {
    ...fill,
    stops: fill.stops.map((stop) => ({
      ...stop,
      opacity: most === 0 ? percent : Math.round((stop.opacity * percent) / most),
    })),
  };
}

/**
 * stopMoved
 *
 * Args:    stops: a gradient's; index: one's; place: where it goes, in percent
 * Returns: the stops in their places' order, and the moved one's index among them: it passes the
 *          others it crosses
 */
export function stopMoved(
  stops: readonly GradientStop[],
  index: number,
  place: number,
): { stops: GradientStop[]; index: number } {
  const moved = stops[index];

  if (!moved) {
    return { stops: [...stops], index };
  }

  const next = { ...moved, place: Math.min(100, Math.max(0, Math.round(place))) };
  const others = stops.filter((_, i) => i !== index);
  // Beside one at the same place, it stays on the side it comes from
  const at = others.filter(
    (stop, i) => stop.place < next.place || (stop.place === next.place && i < index),
  ).length;

  return { stops: [...others.slice(0, at), next, ...others.slice(at)], index: at };
}

/**
 * stopAdded
 *
 * Args:    stops: a gradient's; place: where, in percent; color: the paint it takes
 * Returns: the stops with one there, as opaque as the gradient is at that place, and its index;
 *          undefined when there are as many as there may be
 */
export function stopAdded(
  stops: readonly GradientStop[],
  place: number,
  color: number,
): { stops: GradientStop[]; index: number } | undefined {
  if (stops.length >= MAX_STOPS) {
    return undefined;
  }

  const { from, to, share } = around(stops, place);
  const opacity = Math.round(from.opacity + (to.opacity - from.opacity) * share);
  return stopMoved([...stops, { place: 0, color, opacity }], stops.length, place);
}

/**
 * stopRemoved
 *
 * Args:    stops: a gradient's; index: one's
 * Returns: the stops without it; undefined when no more may go
 */
export const stopRemoved = (
  stops: readonly GradientStop[],
  index: number,
): GradientStop[] | undefined =>
  stops.length <= MIN_STOPS ? undefined : stops.filter((_, i) => i !== index);

/**
 * turnedRound
 *
 * Args:    stops: a gradient's
 * Returns: them from the last to the first
 */
export const turnedRound = (stops: readonly GradientStop[]): GradientStop[] =>
  [...stops].reverse().map((stop) => ({ ...stop, place: 100 - stop.place }));

/**
 * around
 *
 * Args:    stops: a gradient's, in their places' order; place: in percent
 * Returns: the two stops the place lies between, and its share of the way from one to the other
 */
export function around(
  stops: readonly GradientStop[],
  place: number,
): { from: GradientStop; to: GradientStop; share: number } {
  const after = stops.findIndex((stop) => stop.place >= place);
  const to = stops[after < 0 ? stops.length - 1 : after] ?? { place: 0, color: 0, opacity: 100 };
  const from = after <= 0 ? to : (stops[after - 1] ?? to);
  const length = to.place - from.place;

  return { from, to, share: length === 0 ? 0 : (place - from.place) / length };
}

// A contained picture has no place nor zoom to choose: it is seen whole
export const CONTAINED = MAX_IMAGE_FIT;
