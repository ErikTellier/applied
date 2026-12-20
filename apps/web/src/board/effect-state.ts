// What the inspector shows of the effects of the bricks selected (docs/specs/inspector-looks.md, items 9
// to 12): the list of a brick as one, its `shadow` column first, then those of its `styleMore`, and
// what several share of it. Apart from what a press writes (effect-edits.ts), which is loaded
// with the panel. Pure functions.
import { hasImageFill, NO_IMAGE, NO_SHADOW, unpackShadow } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { type Effect, parseStyle } from '@applied/contracts/style-more';
import { effectKinds, type EffectKind } from './effect-kinds.js';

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

/**
 * kindsOf
 *
 * Args:    a brick's shape and picture
 * Returns: the effects it takes (effect-kinds.ts)
 */
export const kindsOf = ({ shape, image }: BrickFields): readonly EffectKind[] =>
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
  // The same settings are the same list, without writing it
  const alike = ({ shadow, styleMore }: BrickFields): boolean =>
    (shadow ?? NO_SHADOW) === (first.shadow ?? NO_SHADOW) && styleMore === first.styleMore;
  // One list a kind of brick (effectKinds), not one a brick
  const taken = new Set(holders.map(kindsOf));

  return {
    list: holders.every((brick) => alike(brick) || JSON.stringify(listOf(brick)) === text)
      ? list
      : 'mixed',
    kinds: kindsOf(first).filter((kind) => [...taken].every((kinds) => kinds.includes(kind))),
  };
}
