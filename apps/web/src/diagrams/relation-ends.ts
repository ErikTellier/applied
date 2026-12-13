// A Database page's relation ends (docs/specs/database-relations-plus.md): what each end says,
// 0..1, 1, 0..N or 1..N, as the crow's-foot head the arrow stores; the span of rows a composite
// end joins, which the bracket is drawn along and the line leaves from the middle of; how a
// composite relation's columns are paired when it is made by dragging or an end is moved to
// another table; and the C a self relation is drawn as. Pure logic, shared by the editor, the
// arrows' store, the panel and the tests; the server keeps the same rules in Rust
// (crates/applied-server/src/agents/database.rs).
import {
  HEAD_MANY,
  HEAD_NONE,
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  SIDE_E,
} from '@applied/contracts/arrow';
import { headerAt, ROW_GAP, ROW_HEIGHT, rowTop, shownColumns } from './database-layout.js';
import type { TableDef } from './database-model.js';

/** A self relation's C: how far out of its table it goes at least, and how much farther for each
 * row more it spans, so loops of one table nest (a crow's foot, 24 long, stands before the turn). */
export const SELF_LOOP = 40;
export const SELF_LOOP_STEP = 12;

/** An end: whether it says many, and its minimum (0 optional, 1 mandatory). */
export interface EndKind {
  many: boolean;
  min: 0 | 1;
}

/**
 * endOfHead
 *
 * Args:    head: a relation end's stored head
 * Returns: what it says: HEAD_MANY reads as 0..N, HEAD_NONE (or any other head) as 1
 */
export function endOfHead(head: number): EndKind {
  switch (head) {
    case HEAD_ZERO_OR_ONE:
      return { many: false, min: 0 };
    case HEAD_ONE_OR_MANY:
      return { many: true, min: 1 };
    case HEAD_MANY:
    case HEAD_ZERO_OR_MANY:
      return { many: true, min: 0 };
    default:
      return { many: false, min: 1 };
  }
}

/**
 * headOf
 *
 * Args:    many: whether the end says many; min: its minimum
 * Returns: the crow's-foot head that says it
 */
export function headOf(many: boolean, min: number): number {
  if (many) {
    return min > 0 ? HEAD_ONE_OR_MANY : HEAD_ZERO_OR_MANY;
  }

  return min > 0 ? HEAD_ONE : HEAD_ZERO_OR_ONE;
}

/**
 * notationOf
 *
 * Args:    head: an end's stored head
 * Returns: its notation, as the panel and read_whiteboard write it: `0..1`, `1`, `0..N`, `1..N`
 */
export function notationOf(head: number): string {
  const end = endOfHead(head);
  return end.many ? `${String(end.min)}..N` : end.min > 0 ? '1' : '0..1';
}

/**
 * normalHead
 *
 * Args:    head: a relation end's stored head
 * Returns: the crow's-foot head it reads as (HEAD_MANY and HEAD_NONE folded in), so a relation
 *          drawn on a Database page always shows one of the four
 */
export function normalHead(head: number): number {
  const end = endOfHead(head === HEAD_NONE ? HEAD_ONE : head);
  return headOf(end.many, end.min);
}

/**
 * rowsSpan
 *
 * Args:    table: a definition; columns: some of its columns' ids; height: its brick's height
 * Returns: the `at`s of the middles of the highest and the lowest of those columns' rows among
 *          the rows its level shows, a column not shown at the header's middle
 *          (docs/specs/database-detail-levels.md, item 4); both the middle (0.5) when none is found
 */
export function rowsSpan(
  table: TableDef,
  columns: readonly number[],
  height: number,
): { top: number; bottom: number } {
  let top = Infinity;
  let bottom = -Infinity;

  const shown = shownColumns(table);

  for (const id of columns) {
    if (!table.columns.some((column) => column.id === id)) {
      continue;
    }

    const index = shown.findIndex((column) => column.id === id);
    const at =
      index >= 0 && height > 0 ? (rowTop(index) + ROW_HEIGHT / 2) / height : headerAt(height);
    top = Math.min(top, at);
    bottom = Math.max(bottom, at);
  }

  return top === Infinity ? { top: 0.5, bottom: 0.5 } : { top, bottom };
}

/**
 * keyColumnsOf
 *
 * Args:    table: a definition
 * Returns: its primary key's columns' ids, in the table's order
 */
export function keyColumnsOf(table: TableDef): number[] {
  return table.columns.filter((column) => column.pk).map((column) => column.id);
}

/**
 * pairColumns
 *
 * Args:
 *   - startTable, from: the foreign key's table and its columns, in order (one at least)
 *   - endTable, to:     the table dropped on, and the row dropped on (undefined: the table itself)
 *
 * Returns: the relation's pairs (docs/specs/database-relations-plus.md, item 3). Several columns
 * dropped on a table pair with its primary key's columns in order (its first columns when it has
 * no key), on a row with that row and the rows after it; one column dropped on a table whose key
 * has several columns pairs with the first, then the start table's columns named as the other key
 * columns (or `<table>_<name>`) complete the pairs. A pair with nothing to pair with is 0 there.
 */
export function pairColumns(
  startTable: TableDef,
  from: readonly number[],
  endTable: TableDef,
  to: number | undefined,
): [number, number][] {
  const keys = keyColumnsOf(endTable);

  if (from.length === 1) {
    const only = from[0] ?? 0;

    if (to !== undefined) {
      return [[only, to]];
    }

    const target = keys[0] ?? endTable.columns[0]?.id ?? 0;
    const pairs: [number, number][] = [[only, target]];

    // The other key columns, each paired with the start's column of its name when there is one
    for (const key of keys.slice(1)) {
      const name = endTable.columns.find((column) => column.id === key)?.name ?? '';
      const match = startTable.columns.find(
        (column) =>
          (column.name === name || column.name === `${endTable.name}_${name}`) &&
          !pairs.some(([used]) => used === column.id),
      );

      if (match) {
        pairs.push([match.id, key]);
      }
    }

    return pairs;
  }

  let targets: number[];

  if (to === undefined) {
    targets = keys.length > 0 ? keys : endTable.columns.map((column) => column.id);
  } else {
    const index = endTable.columns.findIndex((column) => column.id === to);
    targets = endTable.columns.slice(Math.max(0, index)).map((column) => column.id);
  }

  return from.map((id, i): [number, number] => [id, targets[i] ?? 0]);
}

/**
 * movedEnd
 *
 * Args:
 *   - pairs:    a composite relation's pairs
 *   - which:    the end moved to another table: 0 its start, 1 its end
 *   - oldTable: the table it left; newTable: the table it was dropped on
 *
 * Returns: the pairs with that end's columns taken in the new table: at the end, its primary key's
 * columns in order; at the start, the columns of the same names (0 where it has none)
 */
export function movedEnd(
  pairs: readonly [number, number][],
  which: 0 | 1,
  oldTable: TableDef,
  newTable: TableDef,
): [number, number][] {
  if (which === 1) {
    const keys = keyColumnsOf(newTable);
    return pairs.map(([from], i): [number, number] => [from, keys[i] ?? 0]);
  }

  return pairs.map(([from, to]): [number, number] => {
    const name = oldTable.columns.find((column) => column.id === from)?.name;
    const match = newTable.columns.find((column) => column.name === name);
    return [match?.id ?? 0, to];
  });
}

/**
 * selfLoop
 *
 * Args:
 *   - out:        where the route's points are written (x, y each)
 *   - side:       the side both ends are on (SIDE_E or SIDE_W)
 *   - x:          that side's x
 *   - startY, endY: the two ends' heights
 *
 * Returns: the number of points (4) of a self relation's C, out of the side by SELF_LOOP, and
 *          SELF_LOOP_STEP farther for each row more it spans, so a loop round another of the same
 *          table goes outside it (docs/specs/database-relations-plus.md, item 13)
 */
export function selfLoop(
  out: Float64Array | Float32Array,
  side: number,
  x: number,
  startY: number,
  endY: number,
): number {
  const rows = Math.max(1, Math.round(Math.abs(endY - startY) / (ROW_HEIGHT + ROW_GAP)));
  const depth = SELF_LOOP + SELF_LOOP_STEP * (rows - 1);
  const outX = side === SIDE_E ? x + depth : x - depth;
  out[0] = x;
  out[1] = startY;
  out[2] = outX;
  out[3] = startY;
  out[4] = outX;
  out[5] = endY;
  out[6] = x;
  out[7] = endY;
  return 4;
}

/**
 * rowMiddles
 *
 * Args:    table: a definition; columns: some of its columns' ids; height: its brick's height
 * Returns: the `at`s of those columns' rows' middles, in the order given (a column the table
 *          lacks left out)
 */
export function rowMiddles(table: TableDef, columns: readonly number[], height: number): number[] {
  const ats: number[] = [];

  for (const id of columns) {
    const index = table.columns.findIndex((column) => column.id === id);

    if (index >= 0 && height > 0) {
      ats.push((rowTop(index) + ROW_HEIGHT / 2) / height);
    }
  }

  return ats;
}
