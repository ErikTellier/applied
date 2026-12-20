// The bricks' drop shadows, apart from PixiJS (docs/specs/shadow-and-image-fill.md): which bricks take
// one and how far it reaches. Each shadow, the brick's own and those its look adds
// (docs/specs/inspector-looks.md, item 10), is an instance of a buffer of its own, gathered a chunk
// at a time (effects.ts): a chunk of a thousand bricks with ten shadows draws ten more quads, and
// one with none draws nothing more.
import {
  MAX_SHADOW_BLUR,
  MIN_SHADOW_OFFSET,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { MAX_SPREAD } from '@applied/contracts/style-more';

/** How far a shadow is drawn past its brick's box at most, in board units: offset, blur and spread. */
export const SHADOW_REACH = MAX_SHADOW_BLUR - MIN_SHADOW_OFFSET + MAX_SPREAD;

/**
 * holdsShadow
 *
 * Args:    shape: a brick's
 * Returns: whether it may have a shadow (docs/specs/shadow-and-image-fill.md, item 1): any box, a
 *          note, a frame, a card, a picture and an icon; not a free text nor a stroke
 */
export function holdsShadow(shape: number): boolean {
  return shape !== SHAPE_TEXT && shape !== SHAPE_STROKE;
}
