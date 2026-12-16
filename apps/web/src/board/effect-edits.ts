// What a press of the inspector's Effects section writes (docs/specs/inspector-looks.md, items 9 to 12):
// a list of effects given to each brick selected, its first shadow in the `shadow` column when that
// can say it, the others in its `styleMore`. A colour chosen may be new to the board: the list says
// which it needs, the engine has the server number them, then applies the edits. Pure functions,
// loaded with the panel.
import { NO_SHADOW, packShadow } from '@applied/contracts/brick';
import { type Effect, MAX_EFFECTS } from '@applied/contracts/style-more';
import type { BrickEdit } from './board-editor.js';
import { kindsOf } from './effect-state.js';
import type { PaintedEdit, Picked } from './inspector-edits.js';
import { styleEdits } from './style-edits.js';

type Shade = Extract<Effect, { kind: 'drop' | 'inner' }>;

/**
 * EffectItem
 *
 * Usage:  an effect as the section shows and sets it: a shadow's `rgba` is its colour alone, opaque,
 *         its `opacity` all of its opacity, whichever of its paint and its percentage holds it.
 */
export type EffectItem = (Shade & { readonly rgba: number }) | Exclude<Effect, Shade>;

/** Whether an effect is a shadow, with an offset, a spread and a colour. */
export const isShade = (item: EffectItem): item is Shade & { readonly rgba: number } =>
  item.kind === 'drop' || item.kind === 'inner';

// A list as the bricks hold it: its first shadow in the column when the column can say it (no spread,
// shown), its paint then holding its opacity, the others in the text
function split(items: readonly EffectItem[]): {
  column: (Shade & { rgba: number }) | undefined;
  rest: readonly EffectItem[];
} {
  const [first, ...rest] = items;

  return first?.kind === 'drop' && first.spread === 0 && first.hidden !== true
    ? { column: first, rest }
    : { column: undefined, rest: items };
}

const columnColour = ({ rgba, opacity }: { rgba: number; opacity: number }): number =>
  ((rgba & 0xffffff00) | Math.round((opacity / 100) * 255)) >>> 0;

/**
 * effectColours
 *
 * Args:    items: a list to write
 * Returns: the colours it needs numbered, 0xRRGGBBAA
 */
export function effectColours(items: readonly EffectItem[]): number[] {
  const { column, rest } = split(items);

  return [
    ...new Set([
      ...(column ? [columnColour(column)] : []),
      ...rest.filter(isShade).map(({ rgba }) => rgba),
    ]),
  ];
}

/**
 * effectEdits
 *
 * Args:    bricks: the bricks selected; items: the list they take, its first MAX_EFFECTS; paint: the
 *          paint of each of effectColours()
 * Returns: one `update` per brick it changes, none for a locked one nor for one that takes no effect
 */
export function effectEdits(
  bricks: readonly Picked[],
  items: readonly EffectItem[],
  paint: (rgba: number) => number,
): BrickEdit[] {
  const { column, rest } = split(items.slice(0, MAX_EFFECTS));
  const shadow = column
    ? packShadow({
        x: column.x,
        y: column.y,
        blur: column.blur,
        color: paint(columnColour(column)),
      })
    : NO_SHADOW;
  const effects = rest.map((item): Effect => {
    if (!isShade(item)) {
      return item;
    }

    const { rgba, ...shade } = item;
    return { ...shade, color: paint(rgba) };
  });

  return styleEdits(bricks, (style, fields) =>
    kindsOf(fields).length === 0
      ? undefined
      : {
          style: { ...style, effects: effects.length > 0 ? effects : undefined },
          ...(shadow === (fields.shadow ?? NO_SHADOW) ? {} : { fields: { shadow } }),
        },
  );
}

/**
 * effectsEdit
 *
 * Args:    items: the list the bricks selected take
 * Returns: it as the engine applies it, its colours numbered first
 */
export const effectsEdit = (items: readonly EffectItem[]): PaintedEdit => ({
  colours: effectColours(items),
  edits: (bricks, paint) => effectEdits(bricks, items, paint),
});
