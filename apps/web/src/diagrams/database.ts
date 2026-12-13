// A Database page's roles, sizes, colours and icons (docs/specs/database-editor.md). A table, an
// enum and a group are each one brick of their role, a table's and an enum's text their
// definition (database-model.ts), made and edited by the interaction
// (board/database-interaction.ts); a relation is an arrow of its role. The roles of the old row
// bricks (`table name` 2, `column` 3, `enum value` 7) are retired: they are kept here only as
// numbers the drawing and the relations' code still read while they are rebuilt on the
// definitions.
//
// The sizes are the table block's (docs/specs/database-tables.md, items 1 to 3, from workbench's
// layout.ts): a header of 44, a body padded 10 above and below and 8 on the sides, rows of 34, 2
// apart (database-layout.ts computes a block's size from them).
//
// A table's icon is its definition's `icon` (null for the table icon).

/** The roles of a Database page's bricks and arrows; 0 is none, an annotation. */
export const ROLE_NONE = 0;
export const ROLE_TABLE = 1;
export const ROLE_TABLE_NAME = 2;
export const ROLE_COLUMN = 3;
export const ROLE_RELATION = 4;
export const ROLE_GROUP = 5;
export const ROLE_ENUM = 6;
export const ROLE_ENUM_VALUE = 7;

/** The roles' names, as the selection's tab is named after them. */
export const ROLE_NAMES: Readonly<Record<number, string>> = {
  [ROLE_TABLE]: 'Table',
  [ROLE_TABLE_NAME]: 'Table',
  [ROLE_COLUMN]: 'Column',
  [ROLE_RELATION]: 'Relation',
  [ROLE_GROUP]: 'Table group',
  [ROLE_ENUM]: 'Enum',
  [ROLE_ENUM_VALUE]: 'Enum',
};

/** A table's width when made, and the least Fit gives it, in board units. */
export const TABLE_WIDTH = 280;

/** The table block's header band, its body's paddings, a row as drawn and the space between two. */
export const HEADER_HEIGHT = 44;
export const BODY_PADDING_X = 8;
export const BODY_PADDING_Y = 10;
export const ROW_HEIGHT = 34;
export const ROW_GAP = 2;

/** The padding of a table's layout (LAYOUT_PADDINGS[1]): the body's sides. */
export const TABLE_PADDING = BODY_PADDING_X;

/** A header brick's height: the band and the body's top padding, less the layout's padding. */
export const HEADER_BRICK_HEIGHT = HEADER_HEIGHT + BODY_PADDING_Y - TABLE_PADDING;

/** A column brick's height: its row and the gap to the next, half above it and half below. */
export const ROW_BRICK_HEIGHT = ROW_HEIGHT + ROW_GAP;

/** An enum's width when made and its least when fitted; its value rows as drawn and as bricks. */
export const ENUM_WIDTH = 200;
export const ENUM_ROW_HEIGHT = 30;
export const ENUM_ROW_BRICK_HEIGHT = ENUM_ROW_HEIGHT + ROW_GAP;

/** A table's icon when made: the icon library's table (docs/specs/database-tables.md, item 2). */
export const TABLE_ICON = 'table';

/** An enum's icon: a list (docs/specs/database-tables.md, item 7). */
export const ENUM_ICON = 'list';

/** The icons a table may take from the Table tab, by the icon library's names, with their names. */
export const TABLE_ICONS: readonly { icon: string; name: string }[] = [
  { icon: 'table', name: 'Table' },
  { icon: 'user', name: 'User' },
  { icon: 'shopping-cart', name: 'Cart' },
  { icon: 'box', name: 'Box' },
  { icon: 'tag', name: 'Tag' },
  { icon: 'map-pin', name: 'Pin' },
  { icon: 'shield', name: 'Shield' },
  { icon: 'link', name: 'Link' },
  { icon: 'credit-card', name: 'Card' },
  { icon: 'chart-column', name: 'Chart' },
  { icon: 'list', name: 'List' },
];

/**
 * tableIconOf
 *
 * Args:    frame: a table's or an enum's frame: its role and its text
 * Returns: the icon its header shows, a name of the icon library: its text when it has one, else
 *          the table's (an enum's list), as a table made before icons has no text
 * Purpose: the one reading of where a table's icon lives, for the blocks, the tab and the rules
 */
export function tableIconOf(frame: { role: number; text: string }): string {
  const icon = frame.text.trim();

  if (icon !== '') {
    return icon;
  }

  return frame.role === ROLE_ENUM ? ENUM_ICON : TABLE_ICON;
}

/** The space a group keeps around its tables, and above them for its name, in board units. */
export const GROUP_MARGIN = 24;
export const GROUP_TITLE_ROOM = 28;

/** A table's colour when made: Blue (BRICK_COLORS[2], its fill BRICK_FILLS[2]). */
export const TABLE_COLOR = 2;

/** An enum's colour when made: Green. */
export const ENUM_COLOR = 3;

/** A group's colour when made: Purple. */
export const GROUP_COLOR = 7;
