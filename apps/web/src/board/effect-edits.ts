// The inspector's Effects section apart from the page (docs/specs/inspector-looks.md, items 9 to 12):
// the list of a brick's effects as one, its `shadow` column first, then those of its `styleMore`;
// what the bricks selected share of it; and a list written back to each of them. A colour chosen may
// be new to the board: effectColours() says which a list needs, the engine has the server number
// them, then effectEdits() writes them. Pure functions: the engine applies what they give.
import {
  hasImageFill,
  NO_IMAGE,
  NO_SHADOW,
  packShadow,
  unpackShadow,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { type Effect, MAX_EFFECTS, parseStyle } from '@applied/contracts/style-more';
import type { BrickEdit } from './board-editor.js';
import { effectKinds, type EffectKind } from './effect-kinds.js';
import type { Picked } from './inspector-edits.js';
import type { PaintColour, ShadowPreset } from './shadow-edits.js';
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

/**
 * EffectsState
 *
 * Usage:  what the bricks selected that take effects share: their list, from the lowest to the
 *         highest, 'mixed' when they differ, and the kinds each of them takes.
 */
export interface EffectsState {
  list: readonly Effect[] | 'mixed';
  kinds: readonly EffectKind[];
}

const kindsOf = ({ shape, image }: BrickFields): readonly EffectKind[] =>
  effectKinds(shape, hasImageFill(shape) && image !== NO_IMAGE);

// A brick's whole list: the column's shadow under the others, its opacity in its paint
function listOf(fields: BrickFields): readonly Effect[] {
  const rest = parseStyle(fields.styleMore).effects ?? [];
  const packed = fields.shadow ?? NO_SHADOW;

  return packed === NO_SHADOW
    ? rest
    : [{ kind: 'drop', ...unpackShadow(packed), spread: 0, opacity: 100 }, ...rest];
}

/**
 * effectsStateOf
 *
 * Args:    bricks: the bricks selected
 * Returns: their effects as the section shows them; undefined when none of them takes one
 */
export function effectsStateOf(bricks: readonly BrickFields[]): EffectsState | undefined {
  const holders = bricks.filter((brick) => kindsOf(brick).length > 0);
  const [first] = holders;

  if (!first) {
    return undefined;
  }

  const list = listOf(first);
  const text = JSON.stringify(list);

  return {
    list: holders.every((brick) => JSON.stringify(listOf(brick)) === text) ? list : 'mixed',
    kinds: kindsOf(first).filter((kind) => holders.every((brick) => kindsOf(brick).includes(kind))),
  };
}

const hasShade = (effect: Effect): effect is Shade =>
  effect.kind === 'drop' || effect.kind === 'inner';

/**
 * effectItems
 *
 * Args:    list: effects as the bricks hold them; colour: the palette
 * Returns: the same as the section shows them
 */
export function effectItems(list: readonly Effect[], colour: PaintColour): EffectItem[] {
  return list.map((effect): EffectItem => {
    if (!hasShade(effect)) {
      return effect;
    }

    const rgba = colour(effect.color);

    return {
      ...effect,
      rgba: (rgba | 0xff) >>> 0,
      opacity: Math.round(((rgba & 0xff) / 255) * effect.opacity),
    };
  });
}

/**
 * presetItem
 *
 * Args:    preset: a shadow to start from; kind: the shadow's
 * Returns: it as an effect
 */
export const presetItem = (
  { x, y, blur, rgba }: ShadowPreset,
  kind: 'drop' | 'inner' = 'drop',
): EffectItem => ({
  kind,
  x,
  y,
  blur,
  spread: 0,
  color: 0,
  rgba: (rgba | 0xff) >>> 0,
  opacity: Math.round(((rgba & 0xff) / 255) * 100),
});

// The blur a blur of the box or of its background starts at
const FIRST_BLUR = 8;

/**
 * withKind
 *
 * Args:    item: an effect; kind: the one it becomes; preset: the shadow a blur becomes
 * Returns: it of that kind, hidden as it was: a shadow keeps its settings as the other one, a blur its
 *          blur
 */
export function withKind(item: EffectItem, kind: EffectKind, preset: ShadowPreset): EffectItem {
  const hidden = item.hidden === true ? { hidden: true } : {};

  if (kind === 'layer' || kind === 'background') {
    return { kind, blur: isShade(item) ? FIRST_BLUR : item.blur, ...hidden };
  }

  return isShade(item) ? { ...item, kind } : { ...presetItem(preset, kind), ...hidden };
}

/**
 * kindsLeft
 *
 * Args:    items: the list; at: an effect of it; kinds: those the bricks take
 * Returns: the kinds it may be: a blur of each kind once alone
 */
export const kindsLeft = (
  items: readonly EffectItem[],
  at: number,
  kinds: readonly EffectKind[],
): EffectKind[] =>
  kinds.filter(
    (kind) =>
      kind === 'drop' ||
      kind === 'inner' ||
      !items.some((item, i) => i !== at && item.kind === kind),
  );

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
 * moved
 *
 * Args:    items: a list; from, to: places in it
 * Returns: the same, the one at `from` now at `to`
 */
export function moved<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  next.splice(to, 0, ...next.splice(from, 1));

  return next;
}
