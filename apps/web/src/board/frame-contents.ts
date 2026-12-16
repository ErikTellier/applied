// The arrows a frame holds (docs/specs/frames.md, Key functionality 4): taken at the moment the
// frame is pressed, copied or deleted, never stored. The bricks it holds say so themselves
// (docs/specs/layouts-without-limits.md, step 2; containers.ts); an arrow is inside when both its
// ends are: anchored to a brick inside (or to the frame itself), or free within the frame's box.
// Pure, so it is unit tested without a page; the selection gives it the arrows anchored to those
// bricks or lying within the frame.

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
 * frameArrows
 *
 * Args:
 *   - frame:  the frame's box
 *   - inside: the keys of the frame and of the bricks it holds, at any depth
 *   - arrows: the arrows that may lie inside it (anchored to those bricks, or within its box)
 *
 * Returns: the arrows whose ends are both on one of those bricks, or free within the box
 */
export function frameArrows(
  frame: { x: number; y: number; width: number; height: number },
  inside: ReadonlySet<string>,
  arrows: readonly FrameArrow[],
): string[] {
  const carried = (end: FrameArrow['start']): boolean =>
    end.brick === null
      ? end.x >= frame.x &&
        end.x <= frame.x + frame.width &&
        end.y >= frame.y &&
        end.y <= frame.y + frame.height
      : inside.has(end.brick);

  return arrows
    .filter((arrow) => carried(arrow.start) && carried(arrow.end))
    .map((arrow) => arrow.key);
}
