// What lies inside a frame (docs/specs/frames.md, Key functionality 4): taken at the moment the
// frame is pressed, copied or deleted, never stored. A brick is inside when its box lies wholly
// within the frame's box and it is drawn over the frame: every brick that is not a frame, and the
// frames ranked after it (a frame drawn inside another), whose own contents are inside too. An
// arrow is inside when both its ends are: anchored to a brick inside (or to the frame itself), or
// free within the frame's box. Pure, so it is unit tested without a page; the selection gives it
// the bricks that meet the frame's box (bricksMeeting, the chunks that box meets only) and the
// arrows anchored to them or lying within it.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { Rect } from './rect.js';

/**
 * FrameBrick
 *
 * Usage:  a brick as the contents read it: its key, its rank in the drawing order, its box and its
 * shape (a Hit of the hit test).
 */
export interface FrameBrick {
  key: string;
  rank: number;
  x: number;
  y: number;
  width: number;
  height: number;
  shape: number;
}

/**
 * FrameArrow
 *
 * Usage:  an arrow as the contents read it: its key, and each end's brick (its key, or null for a
 * free end) and place.
 */
export interface FrameArrow {
  key: string;
  start: { brick: string | null; x: number; y: number };
  end: { brick: string | null; x: number; y: number };
}

/**
 * FrameContents
 *
 * Usage:  the keys of what lies inside a frame: its bricks, in the order given, and its arrows.
 */
export interface FrameContents {
  bricks: string[];
  arrows: string[];
}

/**
 * frameContents
 *
 * Args:
 *   - frame:  the frame
 *   - bricks: the bricks around it (those meeting its box at least), the frame among them or not
 *   - arrows: the arrows that may lie inside it (anchored to those bricks, or within its box)
 *
 * Returns: the bricks inside it (item 4: wholly within its box, drawn over it) and the arrows
 * whose ends are both on a brick inside, on the frame, or free within its box
 */
export function frameContents(
  frame: FrameBrick,
  bricks: readonly FrameBrick[],
  arrows: readonly FrameArrow[],
): FrameContents {
  const box: Rect = {
    minX: frame.x,
    minY: frame.y,
    maxX: frame.x + frame.width,
    maxY: frame.y + frame.height,
  };
  const inside = new Set<string>();

  for (const brick of bricks) {
    if (
      brick.key !== frame.key &&
      (brick.shape !== SHAPE_FRAME || brick.rank > frame.rank) &&
      brick.x >= box.minX &&
      brick.y >= box.minY &&
      brick.x + brick.width <= box.maxX &&
      brick.y + brick.height <= box.maxY
    ) {
      inside.add(brick.key);
    }
  }

  const carried = (end: FrameArrow['start']): boolean =>
    end.brick === null
      ? end.x >= box.minX && end.x <= box.maxX && end.y >= box.minY && end.y <= box.maxY
      : end.brick === frame.key || inside.has(end.brick);
  const found = new Set<string>();

  for (const arrow of arrows) {
    if (carried(arrow.start) && carried(arrow.end)) {
      found.add(arrow.key);
    }
  }

  return { bricks: [...inside], arrows: [...found] };
}
