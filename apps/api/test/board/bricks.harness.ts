// Bricks for the board's tests (docs/specs/brick.md), from short rows: a place, a size and a fill,
// the rest a plain brick's (a thin solid border, size M, no text) unless given.
import { allocateBricks, BRICK_FILLS, type Bricks } from '@applied/contracts/brick';

/**
 * BrickRow
 *
 * Usage:  [x, y, width, height, fill?, text?]: a brick's place, size, fill index (0 by default)
 * and text ('' by default).
 */
export type BrickRow = [number, number, number, number, number?, string?];

/**
 * bricksOf
 *
 * Args:    rows: the bricks, in drawing order
 * Returns: them as columns, with a thin solid border and text size M
 */
export function bricksOf(rows: BrickRow[]): Bricks {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, width, height, fill = 0, text = ''], i) => {
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = width;
    bricks.height[i] = height;
    bricks.fill[i] = fill;
    bricks.border[i] = 1;
    bricks.textSize[i] = 1;
    bricks.text[i] = text;
  });

  return bricks;
}

/**
 * fillRgb
 *
 * Args:    fill: an index in BRICK_FILLS
 * Returns: its colour as [red, green, blue]
 */
export function fillRgb(fill: number): [number, number, number] {
  const color = BRICK_FILLS[fill] ?? BRICK_FILLS[0];

  return [(color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff];
}
