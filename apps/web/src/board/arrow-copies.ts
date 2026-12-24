// The copies of arrows, for Dupliquer and for a paste (docs/specs/arrows.md, Key functionality 9):
// an end anchored to a brick copied is anchored to its copy, every other end becomes free where it
// was, moved with the copies; the bends of a route shaped by hand move with them
// (docs/specs/arrow-shaping.md). Shared by inspector-edits.ts and clipboard.ts. Pure functions:
// the engine applies what they give.
//
// Free anchors (docs/specs/free-anchors.md, item 7): an end on an arrow copied with it sits on the
// copy, hosts created first in the batch; on an arrow not copied, it is free where it was. A
// carried end stays carried when the other end stays anchored, at its offset as drawn.
import type { ArrowRoute, PageArrow } from './arrows.js';
import type { ArrowEdit } from './board-editor.js';

/**
 * PickedArrow
 *
 * Usage:  an arrow selected: its key, its fields and the places of its ends as drawn, x0, y0,
 * x1, y1.
 */
export interface PickedArrow {
  key: string;
  fields: PageArrow;
  ends?: [number, number, number, number] | undefined;
}

/**
 * CopiedArrow
 *
 * Usage:  an arrow as copied: its fields, both ends free at their places; the index among the
 * bricks copied of the brick each end stays anchored to (null: free).
 */
export interface CopiedArrow {
  arrow: PageArrow;
  on: [number | null, number | null];
  /** The index among the arrows copied of the arrow each end sits on (null: none copied). */
  hosts?: [number | null, number | null];
  /** Each end's offset from the other end as drawn, for a carried end (null otherwise). */
  carried?: [{ x: number; y: number } | null, { x: number; y: number } | null];
}

/**
 * pickedArrowOf
 *
 * Args:    key: an arrow's key; drawn: its route and fields
 * Returns: the arrow selected, with its ends' places
 */
export function pickedArrowOf(key: string, drawn: ArrowRoute): PickedArrow {
  const { route, count, fields } = drawn;
  const last = Math.max(0, count - 1);

  return {
    key,
    fields,
    ends:
      count >= 2
        ? [route[0] ?? 0, route[1] ?? 0, route[last * 2] ?? 0, route[last * 2 + 1] ?? 0]
        : undefined,
  };
}

/**
 * wholeRelations
 *
 * Args:    arrows: those about to be copied; bricks: the keys of the bricks copied with them
 * Returns: the same, less the relations with a table left behind (docs/specs/database-diagram.md): one
 *          holds two columns or is nothing
 */
export const wholeRelations = (
  arrows: readonly PickedArrow[],
  bricks: ReadonlySet<string>,
): PickedArrow[] =>
  arrows.filter(
    ({ fields: { definition = '', start, end } }) =>
      definition === '' || (bricks.has(start.brick ?? '') && bricks.has(end.brick ?? '')),
  );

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
  const arrowIndex = new Map(arrows.map(({ key }, i) => [key, i]));

  return arrows.map(({ fields: own, ends }) => {
    // Over every brick, as a copy of a brick is: not in its original's place among them
    const fields = { ...own };
    delete fields.order;
    // Every end free at its place, neither on an arrow nor carried: where one anchored to a
    // copied brick or arrow goes free when that copy is not made
    const place = (end: PageArrow['start'], i: 0 | 1): PageArrow['start'] => ({
      brick: null,
      side: end.side,
      at: end.at,
      x: ends ? (ends[i * 2] ?? end.x) : end.x,
      y: ends ? (ends[i * 2 + 1] ?? end.y) : end.y,
    });
    const on = (end: PageArrow['start']): number | null =>
      end.brick === null ? null : (index.get(end.brick) ?? null);
    const host = (end: PageArrow['start']): number | null =>
      end.arrow === undefined || end.arrow === null ? null : (arrowIndex.get(end.arrow) ?? null);
    const start = place(fields.start, 0);
    const end = place(fields.end, 1);
    const offset = (
      which: PageArrow['start'],
      mine: PageArrow['start'],
      other: PageArrow['start'],
    ): { x: number; y: number } | null =>
      which.carried === true ? { x: mine.x - other.x, y: mine.y - other.y } : null;

    return {
      arrow: { ...fields, start, end },
      on: [on(fields.start), on(fields.end)],
      hosts: [host(fields.start), host(fields.end)],
      carried: [offset(fields.start, start, end), offset(fields.end, end, start)],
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
 * bends moved by (dx, dy)
 */
export function arrowCopies(
  arrows: readonly CopiedArrow[],
  refs: readonly (string | undefined)[],
  dx: number,
  dy: number,
  ref: () => string,
): (ArrowEdit & { op: 'create' })[] {
  return arrowCopyPairs(arrows, refs, dx, dy, ref).map(({ copy }) => copy);
}

/**
 * arrowCopyPairs
 *
 * Args:    arrowCopies' own
 * Returns: arrowCopies' creates, in their order (the arrows others hang on first), each with the
 *          place of the arrow it copies among those given; a relation is copied only with both its
 *          tables (docs/specs/database-diagram.md), and nothing hangs on one that is not
 */
export function arrowCopyPairs(
  arrows: readonly CopiedArrow[],
  refs: readonly (string | undefined)[],
  dx: number,
  dy: number,
  ref: () => string,
): { of: number; copy: ArrowEdit & { op: 'create' } }[] {
  const made = (i: number | null): boolean => i !== null && refs[i] !== undefined;
  const arrowRefs = arrows.map(({ arrow, on }) =>
    (arrow.definition ?? '') === '' || (made(on[0]) && made(on[1])) ? `a:${ref()}` : undefined,
  );
  const creates = arrows.map(({ arrow, on, hosts, carried }, n) => {
    const copy = (
      end: PageArrow['start'],
      i: number | null,
      host: number | null | undefined,
    ): PageArrow['start'] => {
      const brick = i === null ? undefined : refs[i];
      const onArrow = host === null || host === undefined ? undefined : arrowRefs[host];

      if (onArrow !== undefined && onArrow !== arrowRefs[n]) {
        return { ...end, brick: null, side: 0, arrow: onArrow, x: end.x + dx, y: end.y + dy };
      }

      return brick === undefined
        ? { ...end, brick: null, x: end.x + dx, y: end.y + dy }
        : { ...end, brick };
    };
    let start = copy(arrow.start, on[0], hosts?.[0]);
    let end = copy(arrow.end, on[1], hosts?.[1]);
    const anchored = (e: PageArrow['start']): boolean => e.brick !== null || e.arrow !== undefined;
    const startOffset = carried?.[0];
    const endOffset = carried?.[1];

    // A carried end stays carried by an end still anchored
    if (startOffset && !anchored(start) && anchored(end)) {
      start = { ...start, x: startOffset.x, y: startOffset.y, carried: true };
    } else if (endOffset && !anchored(end) && anchored(start)) {
      end = { ...end, x: endOffset.x, y: endOffset.y, carried: true };
    }

    return {
      op: 'create' as const,
      kind: 'arrow' as const,
      ref: arrowRefs[n] ?? `a:${ref()}`,
      arrow: {
        ...arrow,
        start,
        end,
        bends: arrow.bends.map((place, k) => place + (k % 2 === 0 ? dx : dy)),
      },
    };
  });

  // Hosts first: a change may only name an arrow created earlier in its batch
  const depth = (n: number, seen: number): number => {
    const hosts = arrows[n]?.hosts;

    if (!hosts || seen > arrows.length) {
      return 0;
    }

    return Math.max(
      ...hosts.map((host) => (host === null || host === n ? 0 : depth(host, seen + 1) + 1)),
    );
  };
  const depths = arrows.map((_, n) => depth(n, 0));

  return creates
    .map((copy, of) => ({ of, copy, depth: depths[of] ?? 0 }))
    .filter(({ of }) => arrowRefs[of] !== undefined)
    .sort((a, b) => a.depth - b.depth)
    .map(({ of, copy }) => ({ of, copy }));
}
