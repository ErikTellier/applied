// The Effects section's list as a person works on it (docs/specs/inspector-looks.md, items 9 to 12),
// apart from the page: the effects shown as the section sets them, one made from a preset, its kind
// changed, its place moved. What the bricks take of it is effect-edits.ts's. Pure functions, loaded
// with the panel.
import type { Effect } from '@applied/contracts/style-more';
import { isShade, type EffectItem } from './effect-edits.js';
import type { EffectKind } from './effect-kinds.js';
import type { PaintColour, ShadowPreset } from './shadow-edits.js';

const hasShade = (effect: Effect): effect is Extract<Effect, { kind: 'drop' | 'inner' }> =>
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
