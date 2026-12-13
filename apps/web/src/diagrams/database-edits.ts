// The selection's tabs of a Database page (docs/specs/diagram-pages.md, item 17): which tab a
// selection shows, from its bricks' or arrows' common role, a brick's key as a change names it,
// a relation's ends, and Arrange every table's layers. Pure. The row bricks' edits (flags, rows
// moved, Keys first, Fit) are retired: a table is one brick whose definition the interaction
// edits (docs/specs/database-editor.md, board/database-interaction.ts).
import { SIDE_E, SIDE_W, type ArrowEnd } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import { arrangeGraph, type GraphLink } from '@applied/contracts/graph';
import { DIRECTION_RIGHT, LAYOUT_LAYERS } from '@applied/contracts/layout';
import { parseColumn, type ColumnFlag } from './columns.js';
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
    // Said in the line (`not null`), or a key's (docs/specs/database-tables.md, item 5)
    notNull: flag((column) => !column.null),
    increment: flag((column) => column.increment),
  };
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
