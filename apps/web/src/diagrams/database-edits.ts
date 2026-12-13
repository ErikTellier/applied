// The selection's tabs of a Database page (docs/specs/diagram-pages.md, item 17): which tab a
// selection shows, from its bricks' or arrows' common role, what a column's flags are, and the
// changes its commands make: a flag set or cleared on columns, a row moved up or down in its
// table. Pure: the engine reads the bricks, applies what these give as one step of its history.
import { SIDE_E, SIDE_W, type ArrowEnd } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import type { BrickEdit } from '../board/board-editor.js';
import { parseColumn, toggledLine, type ColumnFlag } from './columns.js';
import {
  ROLE_COLUMN,
  ROLE_ENUM,
  ROLE_ENUM_VALUE,
  ROLE_GROUP,
  ROLE_RELATION,
  ROLE_TABLE,
  ROLE_TABLE_NAME,
} from './database.js';

/**
 * editId
 *
 * Args:    key: a brick's key on the page: `#id` once saved, its reference before
 * Returns: what a change names it by: its id, or its reference
 */
export function editId(key: string): number | string {
  return key.startsWith('#') ? Number(key.slice(1)) : key;
}

/** A Database page's selection tabs, by the role of what is selected. */
export type DatabaseTab = 'Table' | 'Column' | 'Relation' | 'Enum' | 'Table group';

/**
 * databaseTabOf
 *
 * Args:    roles: the roles of what is selected (bricks, or arrows)
 * Returns: the tab they show: a table's frame or header a Table, columns a Column, an enum or its
 *          values an Enum, a group a Table group, relations a Relation; undefined when they mix
 *          roles, or have none (annotations, which show the whiteboard's tabs)
 */
export function databaseTabOf(roles: readonly number[]): DatabaseTab | undefined {
  const tabs = new Set(roles.map((role) => TAB_OF_ROLE[role]));
  const [tab] = tabs;

  return tabs.size === 1 ? tab : undefined;
}

const TAB_OF_ROLE: Readonly<Record<number, DatabaseTab | undefined>> = {
  [ROLE_TABLE]: 'Table',
  [ROLE_TABLE_NAME]: 'Table',
  [ROLE_COLUMN]: 'Column',
  [ROLE_RELATION]: 'Relation',
  [ROLE_ENUM]: 'Enum',
  [ROLE_ENUM_VALUE]: 'Enum',
  [ROLE_GROUP]: 'Table group',
};

/** The flags a Column tab toggles: each on, off, or 'mixed' across the columns selected. */
export type ColumnFlags = Record<ColumnFlag, boolean | 'mixed'>;

/**
 * columnFlagsOf
 *
 * Args:    lines: the columns' lines
 * Returns: each flag's common state
 */
export function columnFlagsOf(lines: readonly string[]): ColumnFlags {
  const columns = lines.map(parseColumn);
  const flag = (read: (column: (typeof columns)[number]) => boolean): boolean | 'mixed' => {
    const on = columns.filter(read).length;
    return on === columns.length ? true : on === 0 ? false : 'mixed';
  };

  return {
    pk: flag((column) => column.pk),
    unique: flag((column) => column.unique),
    null: flag((column) => column.null),
    increment: flag((column) => column.increment),
  };
}

/**
 * flagEdits
 *
 * Args:    columns: the columns selected, by key, with their fields; flag: the flag toggled
 * Returns: the changes that set it on every one when one at least lacks it, else clear it
 */
export function flagEdits(
  columns: readonly { key: string; fields: BrickFields }[],
  flag: ColumnFlag,
): BrickEdit[] {
  const on = columnFlagsOf(columns.map((column) => column.fields.text))[flag] !== true;

  return columns.flatMap(({ key, fields }) => {
    const text = toggledLine(fields.text, flag, on);
    return text === fields.text
      ? []
      : [{ op: 'update' as const, id: editId(key), fields: { text } }];
  });
}

/**
 * movedRowEdit
 *
 * Args:    rows: a table's rows, header aside, by key with their fields; key: the row moved;
 *          direction: -1 up, 1 down
 * Returns: the change that moves it past its neighbour (the table's layout reads the order from
 *          the rows' tops, so it lands there), none at the table's end
 */
export function movedRowEdit(
  rows: readonly { key: string; fields: BrickFields }[],
  key: string,
  direction: -1 | 1,
): BrickEdit | undefined {
  const sorted = [...rows].sort((a, b) => a.fields.y - b.fields.y);
  const at = sorted.findIndex((row) => row.key === key);
  const past = sorted[at + direction];

  if (at < 0 || !past) {
    return undefined;
  }

  // Past its neighbour's middle: before it going up, after it going down
  const y = past.fields.y + direction * (past.fields.height / 2 + 0.5);

  return { op: 'update', id: editId(key), fields: { y } };
}

/**
 * relationEnds
 *
 * Args:    start, end: a relation's ends as drawn, each on its row; startRow, endRow: those rows'
 *          fields, when both ends are on rows
 * Returns: the ends set on the sides of the rows that face each other, at their middles, as the
 *          DBML tools draw a relation (docs/specs/diagram-pages.md, item 13); the ends as drawn
 *          when one is not on a row
 */
export function relationEnds<B>(
  start: ArrowEnd<B>,
  end: ArrowEnd<B>,
  startRow: BrickFields | undefined,
  endRow: BrickFields | undefined,
): { start: ArrowEnd<B>; end: ArrowEnd<B> } {
  if (!startRow || !endRow) {
    return { start, end };
  }

  // The many side's row left of the one side's: from its right side to the other's left
  const rightward = startRow.x + startRow.width / 2 <= endRow.x + endRow.width / 2;
  const side = (row: BrickFields, onRight: boolean): Pick<ArrowEnd, 'side' | 'at' | 'x' | 'y'> => ({
    side: onRight ? SIDE_E : SIDE_W,
    at: 0.5,
    x: onRight ? row.x + row.width : row.x,
    y: row.y + row.height / 2,
  });

  return {
    start: { ...start, ...side(startRow, rightward) },
    end: { ...end, ...side(endRow, !rightward) },
  };
}
