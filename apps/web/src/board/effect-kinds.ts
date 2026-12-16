// What a brick's look asks for as effects (docs/specs/inspector-looks.md, step 2), read from its
// `styleMore`, and which of them its shape takes: what the passes gather their instances from
// (effects.ts), what leaves a softened body out of its chunk's mesh (gpu-layout.ts) and what the
// inspector offers (effect-edits.ts). Apart from PixiJS and from the GPU's layout.
import {
  hasImageFill,
  NO_SHADOW,
  packShadow,
  SHAPE_ICON,
  SHAPE_IMAGE,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { type Effect, NO_STYLE, parseStyle, type StyleMore } from '@applied/contracts/style-more';

/** What the byte of a spread holds for a spread of 0: it goes down to −32. */
export const SPREAD_ZERO = 32;

/** A shadow as it is drawn: packed as a brick's `shadow` is, its spread, its opacity in percent. */
export interface Shade {
  readonly packed: number;
  readonly spread: number;
  readonly opacity: number;
}

/**
 * DrawnEffects
 *
 * Usage:  the effects of a look that are shown, those past the brick's `shadow` column: its drop and
 *         inner shadows, from the lowest to the highest, and its two blurs in board units, 0 for none.
 */
export interface DrawnEffects {
  readonly drops: readonly Shade[];
  readonly inners: readonly Shade[];
  readonly layer: number;
  readonly background: number;
}

/** What effectsOf() gives a brick without any: one object. */
export const NOTHING: DrawnEffects = { drops: [], inners: [], layer: 0, background: 0 };

// The effects of each look read: parseStyle gives the same object for the same text
const READ = new WeakMap<StyleMore, DrawnEffects>();

const shades = (effects: readonly Effect[], kind: 'drop' | 'inner'): Shade[] =>
  effects.flatMap((effect) =>
    effect.kind === kind && effect.hidden !== true
      ? [{ packed: packShadow(effect), spread: effect.spread, opacity: effect.opacity }]
      : [],
  );

const blurOf = (effects: readonly Effect[], kind: 'layer' | 'background'): number =>
  effects.reduce(
    (found, effect) => (effect.kind === kind && effect.hidden !== true ? effect.blur : found),
    0,
  );

/**
 * effectsOf
 *
 * Args:    styleMore: a brick's, undefined or '' for none
 * Returns: the effects it shows, the same object for the same text; nothing made for a brick without
 */
export function effectsOf(styleMore: string | undefined): DrawnEffects {
  const style = parseStyle(styleMore);

  if (style === NO_STYLE || !style.effects) {
    return NOTHING;
  }

  let drawn = READ.get(style);

  if (!drawn) {
    const { effects } = style;
    drawn = {
      drops: shades(effects, 'drop'),
      inners: shades(effects, 'inner'),
      layer: blurOf(effects, 'layer'),
      background: blurOf(effects, 'background'),
    };
    READ.set(style, drawn);
  }

  return drawn;
}

/** A kind of effect. */
export type EffectKind = Effect['kind'];

const ALL_KINDS: readonly EffectKind[] = ['drop', 'inner', 'layer', 'background'];
const DROP_ALONE: readonly EffectKind[] = ['drop'];
const SHADOWS: readonly EffectKind[] = ['drop', 'inner'];
const SHARP: readonly EffectKind[] = ['drop', 'inner', 'background'];
const NO_KINDS: readonly EffectKind[] = [];

/**
 * effectKinds
 *
 * Args:    shape: a brick's; pictured: whether it has a picture
 * Returns: the effects it takes: every one for a box, a note, a frame and a card; a picture's two
 *          shadows; an icon's drop shadow, its silhouette's. A picture is not softened, nor a box
 *          filled with one. None for a free text and a stroke
 */
export function effectKinds(shape: number, pictured: boolean): readonly EffectKind[] {
  switch (shape) {
    case SHAPE_TEXT:
    case SHAPE_STROKE:
      return NO_KINDS;
    case SHAPE_ICON:
      return DROP_ALONE;
    case SHAPE_IMAGE:
      return SHADOWS;
    default:
      return pictured && hasImageFill(shape) ? SHARP : ALL_KINDS;
  }
}

/**
 * softened
 *
 * Args:    shape: a brick's; pictured: whether it has a picture; styleMore: its look's settings
 * Returns: how far its body is softened, in board units: 0 for a brick drawn by its chunk's mesh
 */
export function softened(shape: number, pictured: boolean, styleMore: string | undefined): number {
  const { layer } = effectsOf(styleMore);
  return layer > 0 && effectKinds(shape, pictured).includes('layer') ? layer : 0;
}

/**
 * showsEffects
 *
 * Args:    shadow: a brick's, styleMore: its look's settings
 * Returns: whether it may have an effect to draw, so whether what draws them is to be loaded
 */
export const showsEffects = (shadow: number | undefined, styleMore: string | undefined): boolean =>
  (shadow ?? NO_SHADOW) !== NO_SHADOW || styleMore?.includes('effects:') === true;
