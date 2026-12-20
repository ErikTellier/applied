// A box's corners one by one as they are drawn (docs/specs/inspector-looks.md, item 4): the four radii
// asked for, shrunk together when two of them do not fit along a side, as CSS shrinks them. Written
// here for the board, in GLSL for its shaders (board-bricks.ts) and in Rust for the server
// (crates/applied-contracts/src/corners.rs).
import { SHAPE_FRAME, SHAPE_RECTANGLE } from './board.brick.js';
import { FIGURE_NONE, figureOf, lookValues } from './board.look.js';

/** The top left, top right, bottom right and bottom left radii, in board units. */
export type Corners = readonly [number, number, number, number];

/**
 * cornersIn
 *
 * Args:    width, height: a box's; corners: the radii asked for
 * Returns: the radii drawn: the same, or all shrunk by one factor when two along a side are longer
 *          than it
 */
export function cornersIn(width: number, height: number, corners: Corners): Corners {
  const [tl, tr, br, bl] = corners;
  const share = Math.min(
    1,
    width / Math.max(tl + tr, 1e-9),
    width / Math.max(bl + br, 1e-9),
    height / Math.max(tl + bl, 1e-9),
    height / Math.max(tr + br, 1e-9),
  );

  return share === 1 ? corners : [tl * share, tr * share, br * share, bl * share];
}

/**
 * isPlainBox
 *
 * Args:    shape: a brick's; look: its look
 * Returns: whether it is a box of four sides, a frame or a rectangle neither leaned, pointed nor of
 *          another figure: the bricks whose corners and sides are set one by one
 */
export function isPlainBox(shape: number, look: number): boolean {
  if (shape === SHAPE_FRAME) {
    return true;
  }

  if (shape !== SHAPE_RECTANGLE) {
    return false;
  }

  const { slant, points } = lookValues(look);
  return slant === 0 && points === 0 && figureOf(look) === FIGURE_NONE;
}

/**
 * cornersHold
 *
 * Args:    width, height: a box's; corners: its radii as drawn (cornersIn); x, y: a point from its
 *          top left corner
 * Returns: whether the point lies in the box so rounded, its edge included
 */
export function cornersHold(
  width: number,
  height: number,
  corners: Corners,
  x: number,
  y: number,
): boolean {
  if (x < 0 || y < 0 || x > width || y > height) {
    return false;
  }

  // Each corner is round over its own square, which may reach past the middle of a side
  return corners.every((radius, i) => {
    const dx = radius - (i === 1 || i === 2 ? width - x : x);
    const dy = radius - (i > 1 ? height - y : y);

    return dx <= 0 || dy <= 0 || Math.hypot(dx, dy) <= radius;
  });
}
