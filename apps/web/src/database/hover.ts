// What of a database page is under the pointer (docs/specs/database-diagram.md, item 4): a table's row, its
// name, a handle, its grip or its button, an enum's value, or a relation's line. view.ts asks it at each move
// and draws what it says; what a press does there is asked of the same answer, so that what is shown and
// what is pressed never disagree. Apart from PixiJS and from the page, so that it is unit tested.
import {
  partAt,
  type Box,
  type TableLayout,
  type TablePart,
  type TypeLayout,
} from '@applied/contracts/database-layout';
import type { SeenBlock } from './blocks.js';
import type { Target } from './focus.js';

/** The zoom (CSS pixels a board unit) from which a table pointed at shows what can be taken of it: smaller,
 * the hand could not tell a handle from a row. */
export const HANDLES_FROM = 0.4;

/** The grip that moves a row, left of it: how far it is from the table's side, and its width. */
export const GRIP = { x: -20, width: 12 } as const;

/** A part of a block: a table's (partAt), the grip of a row, a value of an enum or a line of a named type by
 * its place, or its header. */
export type BlockPart =
  TablePart | { part: 'grip'; column: number } | { part: 'value'; at: number };

/** What is under the pointer: a block's part, `x` and `y` being from its corner, or a relation. */
export type Pointed =
  | { kind: 'block'; key: string; part: BlockPart; x: number; y: number }
  | { kind: 'relation'; key: string };

/** A block as it is drawn, and its parts' boxes. */
export interface Placed {
  block: Readonly<SeenBlock>;
  layout: TableLayout | TypeLayout;
}

/** What is asked of the board: the blocks in view, one of them, the order of what is seen on top of a point
 * (a note may cover a table), and the relation whose line is there. */
export interface Ground {
  blocks: () => Iterable<Placed>;
  block: (key: string) => Placed | undefined;
  topAt: (x: number, y: number) => number;
  relationAt: (x: number, y: number) => string | undefined;
}

const holds = (box: Box, x: number, y: number): boolean =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

/**
 * partOf
 *
 * Args:    layout: a block's; x, y: a point from its corner; handles: whether it shows its handles, its
 *          grip and its button, which reach past its sides
 * Returns: its part there, null outside it
 */
export function partOf(
  layout: TableLayout | TypeLayout,
  x: number,
  y: number,
  handles: boolean,
): BlockPart | null {
  if (!('handles' in layout)) {
    const at = layout.rows.findIndex((row) => holds(row, x, y));

    return at >= 0
      ? { part: 'value', at }
      : holds(layout.header, x, y)
        ? { part: holds(layout.name, x, y) ? 'title' : 'header' }
        : null;
  }

  const part = partAt(layout, x, y, handles);

  if (part || !handles || x >= 0 || x < GRIP.x - 2) {
    return part;
  }

  // Between the grip and the table's side too: the hand goes from one to the other without losing it
  const row = layout.rows.find(({ box }) => y >= box.y && y < box.y + box.height);

  return row ? { part: 'grip', column: row.column } : null;
}

/**
 * pointedAt
 *
 * Args:    ground: the board; x, y: a point of it; scale: the view's, CSS pixels a board unit; held: the key
 *          of the table pointed at until now, whose handles are shown
 * Returns: what is there: the handles of that table first, as they are over everything, then the topmost
 *          block, unless something else covers it, then a relation
 */
export function pointedAt(
  ground: Ground,
  x: number,
  y: number,
  scale: number,
  held?: string,
): Pointed | undefined {
  const handles = scale >= HANDLES_FROM;
  const last = held === undefined ? undefined : ground.block(held);
  const at = ({ block, layout }: Placed, shown: boolean): Pointed | undefined => {
    const [inX, inY] = [x - block.x, y - block.y];
    const part = partOf(layout, inX, inY, shown);
    return part ? { kind: 'block', key: block.key, part, x: inX, y: inY } : undefined;
  };

  if (last && handles) {
    const kept = at(last, true);

    if (kept?.kind === 'block' && ['handle', 'add', 'grip'].includes(kept.part.part)) {
      return kept;
    }
  }

  let top: Placed | undefined;

  for (const placed of ground.blocks()) {
    const { block, layout } = placed;

    if (
      holds({ x: block.x, y: block.y, width: layout.width, height: layout.height }, x, y) &&
      (!top || block.rank > top.block.rank)
    ) {
      top = placed;
    }
  }

  if (top) {
    return ground.topAt(x, y) > top.block.rank ? undefined : at(top, handles);
  }

  const relation = ground.relationAt(x, y);

  return relation === undefined ? undefined : { kind: 'relation', key: relation };
}

/** The column of a part, null for one that is of the whole block. */
export const columnOf = (part: BlockPart): number | null => ('column' in part ? part.column : null);

/** What lights up when a part is pointed at (focusOf). */
export const targetOf = (pointed: Pointed): Target =>
  pointed.kind === 'relation'
    ? pointed
    : { kind: 'block', key: pointed.key, column: columnOf(pointed.part) };

/** Whether two answers say the same part, wherever in it. */
export function samePointed(a: Pointed | undefined, b: Pointed | undefined): boolean {
  if (!a || !b) {
    return a === b;
  }

  return a.kind === 'relation' || b.kind === 'relation'
    ? a.kind === b.kind && a.key === b.key
    : a.key === b.key && JSON.stringify(a.part) === JSON.stringify(b.part);
}
