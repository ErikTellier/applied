// The copies of arrows, for Dupliquer and for a paste (docs/specs/arrows.md, Key functionality 9):
// an end anchored to a brick copied is anchored to its copy, every other end becomes free where it
// was, moved with the copies; the offsets set by hand move with them. Shared by inspector-edits.ts
// and clipboard.ts. Pure functions: the engine applies what they give.
import { MIDDLE_SEGMENTS, middleSegment, type SegmentGrip } from './arrow-route.js';
import type { ArrowRoute, PageArrow } from './arrows.js';
import type { ArrowEdit } from './board-editor.js';

/**
 * PickedArrow
 *
 * Usage:  an arrow selected: its key, its fields, whether each middle segment of its route is
 * vertical (its offset an x, else a y) and the places of its ends as drawn, x0, y0, x1, y1.
 */
export interface PickedArrow {
  key: string;
  fields: PageArrow;
  vertical?: boolean[];
  ends?: [number, number, number, number] | undefined;
}

/**
 * CopiedArrow
 *
 * Usage:  an arrow as copied: its fields, both ends free at their places; the index among the
 * bricks copied of the brick each end stays anchored to (null: free); its segments' directions.
 */
export interface CopiedArrow {
  arrow: PageArrow;
  on: [number | null, number | null];
  vertical: boolean[];
}

/**
 * pickedArrowOf
 *
 * Args:    key: an arrow's key; drawn: its route and fields
 * Returns: the arrow selected, with its segments' directions and its ends' places
 */
export function pickedArrowOf(key: string, drawn: ArrowRoute): PickedArrow {
  const grip: SegmentGrip = { x: 0, y: 0, vertical: false };
  const { route, count, fields } = drawn;
  const last = Math.max(0, count - 1);

  return {
    key,
    fields,
    vertical: Array.from(
      { length: MIDDLE_SEGMENTS },
      (_, k) => middleSegment(grip, route, count, k) && grip.vertical,
    ),
    ends:
      count >= 2
        ? [route[0] ?? 0, route[1] ?? 0, route[last * 2] ?? 0, route[last * 2 + 1] ?? 0]
        : undefined,
  };
}

/**
 * copiedArrows
 *
 * Args:    arrows: the arrows selected; index: the place of each brick copied among them, by key
 * Returns: the arrows as copied: an end on a brick copied keeps it (by index), every other end
 * free at its place
 */
export function copiedArrows(
  arrows: readonly PickedArrow[],
  index: ReadonlyMap<string, number>,
): CopiedArrow[] {
  return arrows.map(({ fields, vertical, ends }) => {
    const place = (end: PageArrow['start'], i: 0 | 1): PageArrow['start'] => ({
      ...end,
      brick: null,
      x: ends ? (ends[i * 2] ?? end.x) : end.x,
      y: ends ? (ends[i * 2 + 1] ?? end.y) : end.y,
    });
    const on = (end: PageArrow['start']): number | null =>
      end.brick === null ? null : (index.get(end.brick) ?? null);
    const startOn = on(fields.start);
    const endOn = on(fields.end);

    return {
      // Every end at its place: where one anchored to a copied brick goes free when that copy
      // is not made
      arrow: { ...fields, start: place(fields.start, 0), end: place(fields.end, 1) },
      on: [startOn, endOn],
      vertical: vertical ?? fields.offsets.map(() => false),
    };
  });
}

/**
 * arrowCopies
 *
 * Args:
 *   - arrows: the arrows as copied
 *   - refs:   the reference of each brick's copy, by its index (undefined: not made)
 *   - dx, dy: how far the copies lie from the originals
 *   - ref:    gives each copy a reference of the page
 *
 * Returns: one `create` per arrow: anchored to the copies of its bricks, its free ends and its
 * offsets moved by (dx, dy)
 */
export function arrowCopies(
  arrows: readonly CopiedArrow[],
  refs: readonly (string | undefined)[],
  dx: number,
  dy: number,
  ref: () => string,
): (ArrowEdit & { op: 'create' })[] {
  return arrows.map(({ arrow, on, vertical }) => {
    const copy = (end: PageArrow['start'], i: number | null): PageArrow['start'] => {
      const brick = i === null ? undefined : refs[i];

      return brick === undefined
        ? { ...end, brick: null, x: end.x + dx, y: end.y + dy }
        : { ...end, brick };
    };

    return {
      op: 'create' as const,
      kind: 'arrow' as const,
      ref: `a:${ref()}`,
      arrow: {
        ...arrow,
        start: copy(arrow.start, on[0]),
        end: copy(arrow.end, on[1]),
        offsets: arrow.offsets.map((offset, k) =>
          offset === null ? null : offset + (vertical[k] === true ? dx : dy),
        ),
      },
    };
  });
}
