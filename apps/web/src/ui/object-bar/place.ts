// Where the bar beside what is chosen goes (docs/specs/one-simple-app.md, item 5): under a whiteboard's objects,
// past the button that makes the next one; over a database's, whose rows go down; on the other side where
// there is no room, and always whole in the board, above the dock. Pure: the bar's component gives it the boxes.
import { boardToScreen, type View, type Viewport } from '../../board/camera.js';

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** What is kept clear at the board's sides, and at its foot, where the dock is. */
const EDGE_PX = 8;
const DOCK_PX = 78;
/** Between it and a screen's bar. */
const GAP_PX = 4;
/** How far from the object: under it, past the next one's button and over the size, 44 px under it, whole; over it. */
const UNDER_PX = 42;
const OVER_PX = 12;

/**
 * boxAround
 *
 * Args:    boxes: some, in board units, turned by `angle` (in turns) around their middle
 * Returns: the box that holds them all, undefined for none
 */
export function boxAround(boxes: Iterable<Box & { angle?: number }>): Box | undefined {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];

  for (const { x, y, width, height, angle = 0 } of boxes) {
    const [cos, sin] = [
      Math.abs(Math.cos(angle * 2 * Math.PI)),
      Math.abs(Math.sin(angle * 2 * Math.PI)),
    ];
    const across = (width * cos + height * sin) / 2;
    const down = (width * sin + height * cos) / 2;
    left = Math.min(left, x + width / 2 - across);
    right = Math.max(right, x + width / 2 + across);
    top = Math.min(top, y + height / 2 - down);
    bottom = Math.max(bottom, y + height / 2 + down);
  }

  return left > right ? undefined : { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * clearOf
 *
 * Args:    at, size: where a bar would go, and its size; others: the boxes it must not cover, the screens' bars
 * Returns: its top, under those it would cover
 */
export function clearOf(
  at: { left: number; top: number },
  size: { width: number; height: number },
  others: readonly Box[],
): number {
  let { top } = at;

  for (const { x, y, width, height } of [...others].sort((a, b) => a.y - b.y)) {
    const crosses =
      x < at.left + size.width && x + width > at.left && y < top + size.height && y + height > top;
    top = crosses ? Math.round(y + height + GAP_PX) : top;
  }

  return top;
}

/**
 * apartFrom
 *
 * Args:    at, size: where a bar would go, and its size; kept: the boxes it must leave seen, the cells chosen of a
 *          small table and the grips of its rows and columns
 * Returns: its top, at the board's own when it would cover one; undefined when it would there too: no bar then
 */
export function apartFrom(
  { left, top }: { left: number; top: number },
  size: { width: number; height: number },
  kept: readonly Box[],
): number | undefined {
  return [top, EDGE_PX].find((from) =>
    kept.every(
      ({ x, y, width, height }) =>
        x >= left + size.width ||
        x + width <= left ||
        y >= from + size.height ||
        y + height <= from,
    ),
  );
}

/**
 * besidePins
 *
 * Args:    at, size: where a bar would go, and its size; pins: the boxes of the remarks' pins; wide: the board's width
 * Returns: its left, at the left of the pins it would cover, else at their right
 */
export function besidePins(
  at: { left: number; top: number },
  size: { width: number; height: number },
  pins: readonly Box[],
  wide: number,
): number {
  const met = pins.filter(({ y, height }) => y < at.top + size.height && y + height > at.top);
  const covered = (left: number): Box | undefined =>
    met.find(({ x, width }) => x < left + size.width && x + width > left);
  // From one pin to the next on each side, until none is covered
  const slid = (next: (pin: Box) => number): number => {
    let { left } = at;

    for (let pin = covered(left); pin; pin = covered(left)) {
      left = next(pin);
    }

    return Math.round(left);
  };
  const before = slid(({ x }) => x - GAP_PX - size.width);
  const after = slid(({ x, width }) => x + width + GAP_PX);

  return before >= EDGE_PX ? before : after + size.width <= wide - EDGE_PX ? after : at.left;
}

/**
 * placeBar
 *
 * Args:    box: what is chosen, in board units; view, viewport: the board's; size: the bar's, in pixels; over:
 *          whether it goes over it rather than under
 * Returns: its left and top in the board, undefined when what is chosen is out of sight
 */
export function placeBar(
  box: Box,
  view: View,
  viewport: Viewport,
  size: { width: number; height: number },
  over: boolean,
): { left: number; top: number } | undefined {
  const corner = boardToScreen(view, viewport, box);
  const right = corner.x + box.width * view.scale;
  const bottom = corner.y + box.height * view.scale;

  if (right < 0 || bottom < 0 || corner.x > viewport.width || corner.y > viewport.height) {
    return undefined;
  }

  const lowest = viewport.height - DOCK_PX - size.height;
  const above = corner.y - (over ? OVER_PX : UNDER_PX) - size.height;
  const under = bottom + UNDER_PX;
  const [first, other] = over ? [above, under] : [under, above];
  const fits = (top: number): boolean => top >= EDGE_PX && top <= lowest;
  const top = fits(first) ? first : fits(other) ? other : lowest;
  const middle = (corner.x + right) / 2 - size.width / 2;

  return {
    left: Math.round(Math.max(EDGE_PX, Math.min(middle, viewport.width - size.width - EDGE_PX))),
    top: Math.round(Math.max(EDGE_PX, top)),
  };
}
