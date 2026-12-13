// The selection's tabs of a Database page (docs/specs/diagram-pages.md, item 17): which tab a
// selection shows, from its bricks' or arrows' common role, what a column's flags are, and the
// changes its commands make: a flag set or cleared on columns, a row moved up or down in its
// table. Pure: the engine reads the bricks, applies what these give as one step of its history.
import { SIDE_E, SIDE_W, type ArrowEnd } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import { arrangeGraph, type GraphLink } from '@applied/contracts/graph';
import { DIRECTION_RIGHT, LAYOUT_LAYERS } from '@applied/contracts/layout';
import type { BrickEdit } from '../board/board-editor.js';
import { FACE_BOLD } from '../board/text-faces.js';
import type { Measure } from '../board/text-layout.js';
import { parseColumn, toggledLine, type ColumnFlag } from './columns.js';
import {
  BODY_PADDING_X,
  headerName,
  TABLE_WIDTH,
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
    // Said in the line (`not null`), or a key's (docs/specs/database-tables.md, item 5)
    notNull: flag((column) => !column.null),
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

// Arrange every table's gaps (GRAPH_GAPS' widest, 64 units): room for a relation's elbow between
// two layers, and for a table's name to be read beside the next
const ARRANGE_GAP = 4;

/**
 * arrangedTables
 *
 * Args:    tables: the page's tables and enums (their frames), in their reading order; links:
 *          from the table a relation ends on (the one side) to the table it starts from, as
 *          indexes into `tables`
 * Returns: each table's new top left corner, by its key: in layers left to right, a table
 *          before those that refer to it, the whole kept where the tables' top left corner was
 *          (Arrange every table, docs/specs/diagram-pages.md, use case 6)
 */
export function arrangedTables(
  tables: readonly { key: string; fields: BrickFields }[],
  links: readonly GraphLink[],
): Map<string, { x: number; y: number }> {
  const placed = new Map<string, { x: number; y: number }>();

  if (tables.length === 0) {
    return placed;
  }

  const minX = Math.min(...tables.map((table) => table.fields.x));
  const minY = Math.min(...tables.map((table) => table.fields.y));
  const graph = arrangeGraph(
    { x: minX, y: minY, width: 0, height: 0 },
    {
      mode: LAYOUT_LAYERS,
      gap: ARRANGE_GAP,
      padding: 0,
      columns: 1,
      children: 0,
      direction: DIRECTION_RIGHT,
    },
    tables.map(({ fields }) => fields),
    links,
  );

  tables.forEach((table, index) => {
    const box = graph.children[index];

    if (box) {
      placed.set(table.key, { x: box.x, y: box.y });
    }
  });

  return placed;
}

/**
 * keysFirstEdits
 *
 * Args:    rows: a table's rows, its header first
 * Returns: the moves that put its key columns (`pk`) first under its header, the others keeping
 *          their order: each row given the place of the row its new rank takes (Keys first,
 *          docs/specs/diagram-pages.md, item 17); none when they are first already
 */
export function keysFirstEdits(rows: readonly { key: string; fields: BrickFields }[]): BrickEdit[] {
  const columns = rows
    .filter((row) => row.fields.role === ROLE_COLUMN)
    .sort((a, b) => a.fields.y - b.fields.y);
  const isKey = (row: { fields: BrickFields }): boolean => parseColumn(row.fields.text).pk;
  const wanted = [...columns.filter(isKey), ...columns.filter((row) => !isKey(row))];

  return wanted.flatMap((row, index) => {
    const slot = columns[index];
    return slot && slot.key !== row.key
      ? [{ op: 'update' as const, id: editId(row.key), fields: { y: slot.fields.y } }]
      : [];
  });
}

// Fitted widths are rounded up to the board's grid of 8
const FIT_STEP = 8;

// The table block's measures across, from workbench's layout.ts (docs/specs/database-tables.md,
// items 1 to 4), in board units: the card's border, a row's padding inside the body, the badge's
// column, the gap between a row's parts, the header's paddings and icon, a flag's padding and the
// gap between two flags
const CARD_BORDER = 1;
const ROW_PADDING = 10;
const BADGE_COLUMN = 22;
const CELL_GAP = 10;
const HEADER_PADDING_LEFT = 16;
const HEADER_PADDING_RIGHT = 14;
const HEADER_ICON = 16;
const FLAG_PADDING = 5;
const FLAG_GAP = 4;

// The font sizes of a header's name, a column's name, its type and its flags
const HEADER_FONT = 14;
const NAME_FONT = 13;
const TYPE_FONT = 12.5;
const FLAG_FONT = 10.5;

/**
 * columnFlagsShown
 *
 * Args:    line: a column's text
 * Returns: the pills its row shows before its type, in their order: `AI` (auto increment), `NN`
 *          (not null, for a column that is not a key) and `CK` (a check), as workbench shows them
 *          (docs/specs/database-tables.md, item 4)
 */
export function columnFlagsShown(line: string): string[] {
  const column = parseColumn(line);
  const flags: string[] = [];

  if (column.increment) {
    flags.push('AI');
  }

  if (!column.null && !column.pk) {
    flags.push('NN');
  }

  if (column.check !== '') {
    flags.push('CK');
  }

  return flags;
}

/**
 * rowWidth
 *
 * Args:    text: a row's text (a column's line, an enum's value, or a header's name as kept);
 *          role: the row's (ROLE_TABLE_NAME, ROLE_COLUMN or ROLE_ENUM_VALUE); measure: the font's
 *          widths at a size of 1, in a face
 * Returns: the card's width this row needs to be shown whole, its borders and body's paddings
 *          included: a header's icon and name; a column's badge, name, flags (each `measure + 10`,
 *          4 apart) and type, 10 between them; an enum value's name alone
 * Purpose: what Fit to its columns measures (docs/specs/database-tables.md, Sizes)
 */
export function rowWidth(text: string, role: number, measure: Measure): number {
  if (role === ROLE_TABLE_NAME) {
    const name = headerName(text);
    return (
      2 * CARD_BORDER +
      HEADER_PADDING_LEFT +
      HEADER_ICON +
      CELL_GAP +
      measure(name, FACE_BOLD) * HEADER_FONT +
      HEADER_PADDING_RIGHT
    );
  }

  const body = 2 * CARD_BORDER + 2 * BODY_PADDING_X + 2 * ROW_PADDING;

  if (role === ROLE_ENUM_VALUE) {
    return body + measure(text.trim()) * NAME_FONT;
  }

  const column = parseColumn(text);
  const flags = columnFlagsShown(text).reduce(
    (total, flag, index) =>
      total + measure(flag, FACE_BOLD) * FLAG_FONT + 2 * FLAG_PADDING + (index > 0 ? FLAG_GAP : 0),
    0,
  );

  return (
    body +
    BADGE_COLUMN +
    CELL_GAP +
    measure(column.name) * NAME_FONT +
    CELL_GAP +
    (flags > 0 ? flags + CELL_GAP : 0) +
    measure(column.type) * TYPE_FONT
  );
}

/**
 * fittedWidth
 *
 * Args:    widths: what each of a table's rows needs (rowWidth), its header's included; least: the
 *          narrowest the table may be (TABLE_WIDTH, an enum's ENUM_WIDTH)
 * Returns: the table's width fitted to its widest row, at least `least`, rounded up to 8 units
 *          (Fit to its columns, docs/specs/diagram-pages.md, item 17)
 */
export function fittedWidth(widths: readonly number[], least = TABLE_WIDTH): number {
  const widest = Math.max(least, ...widths);
  return Math.ceil(widest / FIT_STEP) * FIT_STEP;
}
