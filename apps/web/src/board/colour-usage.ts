// The colours a selection paints with, and what changes one of them (docs/specs/variables-and-
// prefabs.md, items 16 to 19): fills, a line's colour (a border's, a text's, an icon's), a border's
// own colour, the fills, gradients' stops and shadows of a look past the columns, and an arrow's
// colour, over the selection and all it holds. A picture's colours are its own: its brick's fill is
// left out. Pure: the engine reads the bricks and applies what these give.
import {
  FIRST_BOARD_COLOR,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { formatStyle, parseStyle, type StyleMore } from '@applied/contracts/style-more';
import { arrowTarget } from './arrows.js';
import type { ArrowEdit, BrickEdit } from './board-editor.js';
import { readFills } from './fill-list.js';
import { target } from './selection.js';

/**
 * PaintRow
 *
 * Usage:  where a paint is read from: one of the board's own colours (8 to 254, the same in every
 * row), or a theme's index read as a fill or as a line's colour.
 */
export type PaintRow = 'own' | 'fill' | 'color';

/**
 * PaintKey
 *
 * Usage:  a colour as a page or a selection paints with it: its paint and the row it is read from.
 */
export interface PaintKey {
  paint: number;
  row: PaintRow;
}

/**
 * PaintUse
 *
 * Usage:  a colour of a selection: its paint and row, and the keys of what paints with it (bricks
 * and arrows), each once.
 */
export interface PaintUse extends PaintKey {
  keys: string[];
}

/**
 * Painted
 *
 * Usage:  a brick of the selection or one it holds: its key and fields.
 */
export interface Painted {
  key: string;
  fields: BrickFields;
}

/**
 * PaintedArrow
 *
 * Usage:  an arrow of the selection: its key and colour.
 */
export interface PaintedArrow {
  key: string;
  color: number;
}

// The row of a paint read as a fill, and as a line's colour
const fillKey = (paint: number): PaintKey => ({
  paint,
  row: paint >= FIRST_BOARD_COLOR ? 'own' : 'fill',
});
const lineKey = (paint: number): PaintKey => ({
  paint,
  row: paint >= FIRST_BOARD_COLOR ? 'own' : 'color',
});

/**
 * keyName
 *
 * Args:    key: a colour
 * Returns: a text naming it alone, for maps
 */
export const keyName = ({ paint, row }: PaintKey): string =>
  row === 'own' ? String(paint) : `${row}:${String(paint)}`;

/**
 * paintsOf
 *
 * Args:    fields: a brick's
 * Returns: the colours it paints with, each once, its look's included
 */
export function paintsOf(fields: BrickFields): PaintKey[] {
  const keys: PaintKey[] = [];

  if (
    fields.shape !== SHAPE_IMAGE &&
    fields.shape !== SHAPE_STROKE &&
    fields.shape !== SHAPE_ICON
  ) {
    keys.push(fillKey(fields.fill));
  }

  if (fields.shape !== SHAPE_IMAGE) {
    keys.push(lineKey(fields.color));
  }

  if (fields.strokeColor !== undefined && fields.strokeColor !== null) {
    keys.push(lineKey(fields.strokeColor));
  }

  for (const paint of stylePaints(parseStyle(fields.styleMore))) {
    keys.push(fillKey(paint));
  }

  const seen = new Set<string>();

  return keys.filter((key) => {
    const name = keyName(key);
    const fresh = !seen.has(name);
    seen.add(name);
    return fresh;
  });
}

/**
 * SeenPaints
 *
 * Usage:  the colours of an object under a point, for the pipette: all it paints with, the one its
 * body is drawn in (undefined where a picture or a gradient is seen, or nothing), and its text's when
 * the two alone are mixed on the edges of its letters (an object seen through mixes others in).
 */
export interface SeenPaints {
  paints: readonly PaintKey[];
  body: PaintKey | undefined;
  text?: PaintKey | undefined;
}

/**
 * seenPaints
 *
 * Args:    fields: a brick's
 * Returns: its colours, its text's, and its body's: its highest fill shown when that is a plain colour, or the
 *          line's for what is drawn with one alone (a pencil's stroke, an icon, a free text)
 */
export function seenPaints(fields: BrickFields): SeenPaints {
  const paints = paintsOf(fields);

  if (fields.shape === SHAPE_STROKE || fields.shape === SHAPE_ICON || fields.shape === SHAPE_TEXT) {
    return { paints, body: lineKey(fields.color) };
  }

  const style = parseStyle(fields.styleMore);
  const top = readFills(fields, style).findLast((fill) => fill.hidden !== true);

  if (top?.kind !== 'colour') {
    return { paints, body: undefined };
  }

  const solid = top.opacity === 100 && style.opacity === undefined;
  const lettered = solid && fields.shape !== SHAPE_FRAME && fields.text.trim() !== '';
  return {
    paints,
    body: fillKey(top.color),
    text: lettered ? lineKey(fields.color) : undefined,
  };
}

/**
 * arrowPaints
 *
 * Args:    color: an arrow's
 * Returns: its one colour, as seenPaints gives a brick's
 */
export function arrowPaints(color: number): SeenPaints {
  const body = lineKey(color);
  return { paints: [body], body };
}

// Every paint a look past the columns holds: its fills', its stops', its shadows'
function stylePaints(style: StyleMore): number[] {
  const paints: number[] = [];

  for (const fill of style.fills ?? []) {
    if (fill.kind === 'colour') {
      paints.push(fill.color);
    } else if (fill.kind === 'linear' || fill.kind === 'radial') {
      paints.push(...fill.stops.map((stop) => stop.color));
    }
  }

  for (const effect of style.effects ?? []) {
    if (effect.kind === 'drop' || effect.kind === 'inner') {
      paints.push(effect.color);
    }
  }

  return paints;
}

/**
 * colourUses
 *
 * Args:    bricks: the selection's and all they hold; arrows: the selection's
 * Returns: the colours they paint with, the most used first (the paint's order then)
 */
export function colourUses(
  bricks: readonly Painted[],
  arrows: readonly PaintedArrow[] = [],
): PaintUse[] {
  const uses = new Map<string, PaintUse>();
  const add = (key: PaintKey, at: string): void => {
    const name = keyName(key);
    const use = uses.get(name);

    if (use) {
      use.keys.push(at);
    } else {
      uses.set(name, { ...key, keys: [at] });
    }
  };

  for (const { key, fields } of bricks) {
    for (const paint of paintsOf(fields)) {
      add(paint, key);
    }
  }

  for (const { key, color } of arrows) {
    add(lineKey(color), key);
  }

  return [...uses.values()].sort(
    (a, b) => b.keys.length - a.keys.length || a.paint - b.paint || a.row.localeCompare(b.row),
  );
}

// A look's paint `from` given `to`; undefined when it holds none
function swappedStyle(text: string | undefined, from: number, to: number): string | undefined {
  const style = parseStyle(text);
  // An object, as the closure's write is not seen by the type checker on a plain flag
  const found = { swapped: false };
  const swap = (color: number): number => {
    if (color === from) {
      found.swapped = true;
      return to;
    }

    return color;
  };
  const fills = style.fills?.map((fill) =>
    fill.kind === 'colour'
      ? { ...fill, color: swap(fill.color) }
      : fill.kind === 'linear' || fill.kind === 'radial'
        ? { ...fill, stops: fill.stops.map((stop) => ({ ...stop, color: swap(stop.color) })) }
        : fill,
  );
  const effects = style.effects?.map((effect) =>
    effect.kind === 'drop' || effect.kind === 'inner'
      ? { ...effect, color: swap(effect.color) }
      : effect,
  );

  return found.swapped ? formatStyle({ ...style, fills, effects }) : undefined;
}

/**
 * recolourEdits
 *
 * Args:    bricks: those to recolour; from: the colour changed; to: the paint taking its place as a
 *          fill, and as a line's colour (the same for one of the board's own colours)
 * Returns: one `update` a brick that paints with it, its other colours left; a locked one left
 */
export function recolourEdits(
  bricks: readonly Painted[],
  from: PaintKey,
  to: { fill: number; line: number },
): BrickEdit[] {
  const asFill = from.row === 'own' || from.row === 'fill';
  const asLine = from.row === 'own' || from.row === 'color';

  return bricks.flatMap(({ key, fields }) => {
    if (fields.locked) {
      return [];
    }

    const changed: Partial<BrickFields> = {};

    if (asFill && fields.fill === from.paint && fields.shape !== SHAPE_IMAGE) {
      changed.fill = to.fill;
    }

    if (asLine && fields.color === from.paint) {
      changed.color = to.line;
    }

    if (asLine && fields.strokeColor === from.paint) {
      changed.strokeColor = to.line;
    }

    if (asFill) {
      const style = swappedStyle(fields.styleMore, from.paint, to.fill);

      if (style !== undefined) {
        changed.styleMore = style;
      }
    }

    return Object.keys(changed).length === 0
      ? []
      : [{ op: 'update' as const, id: target(key), fields: changed }];
  });
}

/**
 * recolourArrowEdits
 *
 * Args:    arrows: those to recolour; from: the colour changed; to: the paint taking its place as a
 *          line's colour
 * Returns: one `update` an arrow drawn in it
 */
export function recolourArrowEdits(
  arrows: readonly PaintedArrow[],
  from: PaintKey,
  to: number,
): ArrowEdit[] {
  if (from.row === 'fill') {
    return [];
  }

  return arrows
    .filter(({ color }) => color === from.paint)
    .map(({ key }) => ({
      op: 'update' as const,
      kind: 'arrow' as const,
      id: arrowTarget(key),
      fields: { color: to },
    }));
}
