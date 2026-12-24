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
import { FAR_UNDER } from './table-paint.js';

/** The zoom (CSS pixels a board unit) from which a table pointed at shows what can be taken of it: that from
 * which its rows are painted. */
export const HANDLES_FROM = FAR_UNDER;

/** The handles shown of a table, with the button that adds a column: those of a row, or of the whole table. */
export interface Held {
  key: string;
  column: number | null;
}

/** The grip that moves a row, left of it: how far it is from the table's side, and its width. */
export const GRIP = { x: -20, width: 12 } as const;

/** The two signs at the right of a table's name: it has triggers, as a view may, and its rows are filtered. */
export type Sign = 'triggers' | 'filtered';

/** A part of a block: a table's (partAt), one of its signs, the grip of a row, a value of an enum or a line of a named type by
 * its place, or its header. */
export type BlockPart =
  TablePart | { part: Sign } | { part: 'grip'; column: number } | { part: 'value'; at: number };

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

const SIGNS: readonly Sign[] = ['triggers', 'filtered'];

// Whether a point of the line of a name is over a sign: the whole height of the line, and half of what is between
// two of them
const onSign = (box: Box | null, x: number): boolean =>
  box !== null && x >= box.x - 1.5 && x < box.x + box.width + 1.5;

const holds = (box: Box, x: number, y: number): boolean =>
  x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

/**
 * partOf
 *
 * Args:    layout: a block's; x, y: a point from its corner; handles: whose it shows, a row's or the whole
 *          table's, with its button and the row's grip, which reach past its sides; undefined for none
 * Returns: its part there, null outside it
 */
export function partOf(
  layout: TableLayout | TypeLayout,
  x: number,
  y: number,
  handles?: { column: number | null },
): BlockPart | null {
  if (!('handles' in layout)) {
    const at = layout.rows.findIndex((row) => holds(row, x, y));

    return at >= 0
      ? { part: 'value', at }
      : !holds(layout.header, x, y)
        ? null
        : {
            part: onSign(layout.triggers, x)
              ? 'triggers'
              : holds(layout.name, x, y)
                ? 'title'
                : 'header',
          };
  }

  const part = partAt(layout, x, y, handles);

  if (part?.part === 'header' || part?.part === 'title') {
    const sign = SIGNS.find((one) => onSign(layout[one], x));

    return sign ? { part: sign } : part;
  }

  // The whole table's handles have no grip beside them: one is a row's, met from it
  if (part || typeof handles?.column !== 'number' || x >= 0 || x < GRIP.x - 2) {
    return part;
  }

  // Between the grip and the table's side too: the hand goes from one to the other without losing it
  const row = layout.rows.find(({ box }) => y >= box.y && y < box.y + box.height);

  return row ? { part: 'grip', column: row.column } : null;
}

/**
 * pointedAt
 *
 * Args:    ground: the board; x, y: a point of it; scale: the view's, CSS pixels a board unit; held: the tables
 *          whose handles are shown, the one pointed at until now first, then those selected
 * Returns: what is there: the handles of these tables first, as they are over everything, then the topmost
 *          block, unless something else covers it, then a relation
 */
export function pointedAt(
  ground: Ground,
  x: number,
  y: number,
  scale: number,
  held: readonly Held[] = [],
): Pointed | undefined {
  const at = ({ block, layout }: Placed, shown?: Held): Pointed | undefined => {
    const [inX, inY] = [x - block.x, y - block.y];
    const part = partOf(layout, inX, inY, shown);
    return part ? { kind: 'block', key: block.key, part, x: inX, y: inY } : undefined;
  };

  for (const one of scale >= HANDLES_FROM ? held : []) {
    const placed = ground.block(one.key);
    const kept = placed && at(placed, one);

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
    return ground.topAt(x, y) > top.block.rank ? undefined : at(top);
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
