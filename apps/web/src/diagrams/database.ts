// A Database page's model (docs/specs/diagram-pages.md, items 10 to 16): its roles, and the bricks
// and arrows a table, a column, an enum, a table group and a relation are made of. A table is a
// frame laid out in a column (gap 0, padding 8, its children as wide as its inside), hugging its
// rows: its header first (the table's name, bold, on its colour's fill), then a row per column,
// the column's line as its text. An enum is drawn the same way, its values for rows. A group is a
// tinted frame around tables. A relation is an elbow arrow from a row to a row, its heads its
// cardinality. Pure: the page applies what these give, as one step of its history.
//
// The sizes are the table block's (docs/specs/database-tables.md, items 1 to 3, from workbench's
// layout.ts): a header of 44, a body padded 10 above and below and 8 on the sides, rows of 34, 2
// apart. A layout has one padding for every side and no gap of 2, so the bricks carry the rest:
// the frame's padding (8) is the body's sides; the header brick, inset by it, is 46 high, so the
// band drawn over the card's top 44 and the body's 10 under it end where it ends; each row brick is
// 36 high, its row of 34 drawn in its middle, 1 kept above and below, so rows are 2 apart. A card
// of n rows is then 8 + 46 + 36n + 8 high: 44 + 10 + 34n + 2(n - 1) + 10, workbench's own.
//
// A table's icon, a name of the icon library, is its frame's text (a table's frame has no title of
// its own: its name is its header's); an empty text reads as the table icon (tableIconOf).
import {
  ALIGN_LEFT,
  BORDER_NONE,
  BORDER_THIN,
  COLOR_INK,
  ORDER_TOP,
  SHAPE_FRAME,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  CHILDREN_FILL,
  DIRECTION_DOWN,
  LAYOUT_COLUMN,
  packLayout,
} from '@applied/contracts/layout';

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

// The text size of a table's rows (S) and of its header (M)
const ROW_TEXT_SIZE = 0;
const HEADER_TEXT_SIZE = 1;

/** A table's and an enum's layout: a column, no gap, padded 8, the rows as wide as its inside. */
export const TABLE_LAYOUT = packLayout({
  mode: LAYOUT_COLUMN,
  gap: 0,
  // LAYOUT_PADDINGS[1], TABLE_PADDING
  padding: 1,
  columns: 2,
  children: CHILDREN_FILL,
  direction: DIRECTION_DOWN,
});

// The fields every brick of a Database page starts from
const base = (role: number): BrickFields => ({
  x: 0,
  y: 0,
  width: TABLE_WIDTH,
  height: ROW_BRICK_HEIGHT,
  fill: 0,
  color: COLOR_INK,
  border: BORDER_NONE,
  dashed: false,
  text: '',
  textSize: ROW_TEXT_SIZE,
  align: ALIGN_LEFT,
  shape: SHAPE_RECTANGLE,
  handSized: true,
  points: '',
  order: ORDER_TOP,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  role,
});

/**
 * NewTable
 *
 * Usage:  what a new table or enum is made of: its frame, its header and its rows, top to bottom.
 */
export interface NewTable {
  frame: BrickFields;
  header: BrickFields;
  rows: BrickFields[];
}

/**
 * newTable
 *
 * Args:    x, y: its top-left corner, in board units; name: its name; lines: its columns' lines
 *          (one `id uuid pk` by default); color: its colour's index
 * Returns: its frame, header and rows, placed under one another as its layout would place them
 */
export function newTable(
  x: number,
  y: number,
  name = 'table_1',
  lines: readonly string[] = ['id uuid pk'],
  color = TABLE_COLOR,
): NewTable {
  return stacked(x, y, TABLE_WIDTH, ROW_BRICK_HEIGHT, ROLE_TABLE, ROLE_COLUMN, name, lines, color);
}

/**
 * newEnum
 *
 * Args:    x, y: its top-left corner; name: its name; values: its values, one a row
 * Returns: its frame, header and value rows, as a small table
 */
export function newEnum(
  x: number,
  y: number,
  name = 'status',
  values: readonly string[] = ['new', 'done'],
  color = ENUM_COLOR,
): NewTable {
  return stacked(
    x,
    y,
    ENUM_WIDTH,
    ENUM_ROW_BRICK_HEIGHT,
    ROLE_ENUM,
    ROLE_ENUM_VALUE,
    name,
    values,
    color,
  );
}

// A table or an enum: a laid-out frame, a header on the colour's fill, a row a line
function stacked(
  x: number,
  y: number,
  width: number,
  rowHeight: number,
  role: number,
  rowRole: number,
  name: string,
  lines: readonly string[],
  color: number,
): NewTable {
  // Inside the frame's padding, where its layout places them
  const left = x + TABLE_PADDING;
  const top = y + TABLE_PADDING;
  const inner = width - 2 * TABLE_PADDING;
  const header: BrickFields = {
    ...base(ROLE_TABLE_NAME),
    x: left,
    y: top,
    width: inner,
    height: HEADER_BRICK_HEIGHT,
    fill: color,
    color,
    text: `**${name}**`,
    textSize: HEADER_TEXT_SIZE,
    rich: true,
  };
  const rows = lines.map((line, i): BrickFields => ({
    ...base(rowRole),
    x: left,
    y: top + HEADER_BRICK_HEIGHT + i * rowHeight,
    width: inner,
    height: rowHeight,
    // The table's colour, which an enum's name as a type is drawn in (database-tables.md, item 4)
    color,
    text: line,
  }));
  const frame: BrickFields = {
    ...base(role),
    x,
    y,
    width,
    height: 2 * TABLE_PADDING + HEADER_BRICK_HEIGHT + lines.length * rowHeight,
    // No icon named: the table's, or an enum's list (tableIconOf), until one is chosen
    shape: SHAPE_FRAME,
    color: 1,
    border: BORDER_THIN,
    layout: TABLE_LAYOUT,
    // Hugging its rows: a row added or removed grows or shrinks it
    handSized: false,
  };

  return { frame, header, rows };
}

/**
 * newRow
 *
 * Args:    under: the row (or header) the new one goes under, its box and colour (the table's, which
 *          the new row takes); line: its text; role: a column's or an enum value's
 * Returns: the row, placed just under the other so the table's layout puts it after it
 */
export function newRow(
  under: { x: number; y: number; width: number; height: number; color?: number },
  line = '',
  role = ROLE_COLUMN,
): BrickFields {
  return {
    ...base(role),
    x: under.x,
    // Half a row down: the layout reads the order from the rows' tops, so it lands right after
    y: under.y + under.height / 2 + 0.5,
    width: under.width,
    height: role === ROLE_ENUM_VALUE ? ENUM_ROW_BRICK_HEIGHT : ROW_BRICK_HEIGHT,
    color: under.color ?? COLOR_INK,
    text: line,
  };
}

/**
 * newGroup
 *
 * Args:    around: the tables' boxes; name: the group's name
 * Returns: a group's frame around them, tinted, its name its title, laid under them
 */
export function newGroup(
  around: readonly { x: number; y: number; width: number; height: number }[],
  name = 'Group',
  color = GROUP_COLOR,
): BrickFields {
  const left = Math.min(...around.map((box) => box.x)) - GROUP_MARGIN;
  const top = Math.min(...around.map((box) => box.y)) - GROUP_MARGIN - GROUP_TITLE_ROOM;
  const right = Math.max(...around.map((box) => box.x + box.width)) + GROUP_MARGIN;
  const bottom = Math.max(...around.map((box) => box.y + box.height)) + GROUP_MARGIN;

  return {
    ...base(ROLE_GROUP),
    x: left,
    y: top,
    width: right - left,
    height: bottom - top,
    shape: SHAPE_FRAME,
    fill: color,
    color,
    border: BORDER_THIN,
    text: name,
    textSize: HEADER_TEXT_SIZE,
    // Under the tables: a group is drawn first (docs/specs/stacking-order.md)
    order: 0,
  };
}

/** The tables' names a new one is not given: `table_1`, `table_2`… the first free. */
export function freeName(taken: ReadonlySet<string>, stem = 'table'): string {
  for (let n = 1; ; n += 1) {
    const name = `${stem}_${String(n)}`;

    if (!taken.has(name)) {
      return name;
    }
  }
}

/**
 * headerName
 *
 * Args:    text: a header's text, as kept (`**orders**`)
 * Returns: the table's or enum's name, its bold markers taken off
 */
export function headerName(text: string): string {
  return text
    .trim()
    .replace(/^\*\*(.*)\*\*$/s, '$1')
    .trim();
}
