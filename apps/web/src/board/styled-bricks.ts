// Which bricks leave the bricks' mesh for what their style asks (docs/specs/inspector-looks.md): told by
// the worker that lays a chunk out (gpu-layout.ts), by the live layer and by the styled layer's own
// gathering (style-table.ts), which must agree to the brick, or one is drawn twice or not at all.
import { hasImageFill, SHAPE_FRAME, SHAPE_NOTE } from '@applied/contracts/brick';
import { isPlainBox } from '@applied/contracts/corners';
import type { StyleMore } from '@applied/contracts/style-more';

/**
 * drawnStyled
 *
 * Args:    shape: a brick's; look: its look; style: its settings
 * Returns: whether its box is drawn otherwise than its columns say (board-styled.ts): a fill over
 *          its first, corners or sides one by one, flipped, or what is behind it blurred: it is seen
 *          through, over a picture most often, and this layer alone is drawn after the pictures, for
 *          when it is too small to be blurred or one of too many. Its opacity is the table of the clips'
 *          (clips.ts), and a picture's or an icon's flip its own layer's
 */
export function drawnStyled(shape: number, look: number, style: StyleMore): boolean {
  if (!hasImageFill(shape) && shape !== SHAPE_FRAME && shape !== SHAPE_NOTE) {
    return false;
  }

  return (
    style.fills?.some((fill) => fill.hidden !== true) === true ||
    (style.flip !== undefined && hasImageFill(shape)) ||
    style.effects?.some((effect) => effect.kind === 'background' && effect.hidden !== true) ===
      true ||
    ((style.corners !== undefined || style.sides !== undefined) && isPlainBox(shape, look))
  );
}
