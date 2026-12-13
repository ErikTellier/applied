// Where the selection's bar sits (docs/specs/whiteboard-shell.md, Key functionality 5): centred
// above the selection, under it when there is no room above, never over it, and kept inside the
// board. A pure function of the selection's screen box and the bar's size, written into an
// object the bar keeps, so following a pan allocates nothing.
import type { ScreenBox } from '../../board/selection-box.js';

/** The room between the selection and the bar, in CSS pixels. */
export const BAR_GAP = 10;

/** The room kept between the bar and the board's edges, in CSS pixels. */
export const BAR_MARGIN = 8;

/**
 * BarPlace
 *
 * Usage:  the bar's top-left corner in CSS pixels of the board, whether it is under the
 *         selection (its menus then open downward), and whether it shows at all (not when the
 *         selection is off the board).
 */
export interface BarPlace {
  x: number;
  y: number;
  below: boolean;
  shown: boolean;
}

/**
 * placeBar
 *
 * Args:
 *   - box:    the selection's box on the screen, and the board's size
 *   - width, height: the bar's size
 *   - out:    the place written
 *
 * Returns: `out`: centred on the selection and kept within the board's margins across; above it
 *          when the bar fits between it and the board's top, else under it when it fits there,
 *          else (a selection taller than the board) at the board's top; hidden when the box is
 *          not shown or lies wholly off the board
 */
export function placeBar(
  box: Readonly<ScreenBox>,
  width: number,
  height: number,
  out: BarPlace,
): BarPlace {
  const right = box.x + box.width;
  const bottom = box.y + box.height;

  out.shown =
    box.shown && right >= 0 && bottom >= 0 && box.x <= box.boardWidth && box.y <= box.boardHeight;

  if (!out.shown) {
    return out;
  }

  const centred = box.x + box.width / 2 - width / 2;
  out.x = Math.max(BAR_MARGIN, Math.min(centred, box.boardWidth - BAR_MARGIN - width));

  const above = box.y - BAR_GAP - height;
  const under = bottom + BAR_GAP;

  if (above >= BAR_MARGIN) {
    out.y = above;
    out.below = false;
  } else if (under + height <= box.boardHeight - BAR_MARGIN) {
    out.y = under;
    out.below = true;
  } else {
    out.y = BAR_MARGIN;
    out.below = false;
  }

  return out;
}
