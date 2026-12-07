// An axis-aligned rectangle of the board, in board units: the bounds of squares, of a cell of
// the grid, of what the view shows.

/**
 * Rect
 *
 * Usage:  a rectangle, edges included.
 * Fields: minX, minY (top-left corner), maxX, maxY (bottom-right corner), in board units
 */
export interface Rect {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

/**
 * intersects
 *
 * Args:    a, b: two rectangles
 * Returns: whether they share at least one point, a common edge or corner included
 */
export function intersects(a: Rect, b: Rect): boolean {
  return a.minX <= b.maxX && b.minX <= a.maxX && a.minY <= b.maxY && b.minY <= a.maxY;
}
