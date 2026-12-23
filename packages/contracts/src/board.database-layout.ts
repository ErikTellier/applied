// The boxes of a database page's blocks from their definitions (docs/specs/database-diagram.md): a
// table's height follows its rows and its width its widest one, an enum's its values. One pure
// function gives the block's size and each part's box, so what is drawn, what is under the pointer
// and where a relation ends never disagree. The server computes the sizes and the rows' middles too
// (crates/applied-contracts/src/database_layout.rs), held by the same fixtures
// (fixtures/database.json).
//
// The letters' widths are a table written here rather than a font measured: the two sides then agree
// to the unit, whatever font a computer draws with.
import { SIDE_E, SIDE_W } from './board.arrow.js';
import type { ColumnDef, Level, Named, TableDef, TypeDef } from './board.database.js';

/** The parts' heights, the least and the most width, in board units, from the approved drawing. */
export const HEADER = 34;
export const PURPOSE = 26;
export const ROW = 28;
export const MORE = 26;
export const MIN_WIDTH = 236;
export const MAX_WIDTH = 520;
export const RADIUS = 8;
export const ENUM_HEADER = 32;
export const ENUM_ROW = 26;
export const ENUM_MIN_WIDTH = 190;

// The room at a row's sides, between its icon and its name, between its name and its type; the icons;
// a mark's pill and the room before it
const PAD = 10;
const GAP = 8;
const APART = 16;
const HEADER_ICON = 15;
const ROW_ICON = 14;
const PILL = 16;
const PILL_GAP = 4;
const PILL_PAD = 6;
const MAX_TYPE = 240;
// The schema before a name: its letters' size, the most room it takes, and that after it
export const SCHEMA_SIZE = 11;
const MAX_SCHEMA = 160;
const SCHEMA_GAP = 2;

// The side of a handle that starts a relation, and of the button that adds a column
const HANDLE = 12;
const ADD = 20;

// What a letter past the tables takes, in thousandths of the size: one of an alphabet, one of the
// scripts written in squares
const OTHER_LETTER = 650;
const SQUARE_LETTER = 1_000;
const FIRST_SQUARE = 0x2e80;

// Inter's widths of U+0020 to U+00FF, Regular and SemiBold, in thousandths of the size
const REGULAR: readonly number[] = [
  281, 288, 466, 633, 642, 982, 644, 300, 365, 365, 501, 662, 288, 460, 288, 360, 631, 407, 610,
  618, 646, 593, 620, 566, 619, 620, 288, 302, 662, 662, 662, 511, 966, 690, 654, 730, 722, 601,
  590, 746, 743, 269, 571, 672, 565, 903, 753, 765, 639, 765, 644, 642, 646, 744, 690, 985, 682,
  679, 629, 365, 360, 365, 471, 456, 323, 562, 612, 571, 612, 583, 370, 613, 591, 242, 242, 549,
  242, 876, 591, 600, 612, 612, 376, 528, 327, 591, 562, 818, 546, 562, 552, 426, 333, 426, 662, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  281, 288, 571, 611, 725, 550, 270, 568, 591, 914, 454, 583, 662, 656, 666, 478, 456, 662, 442,
  446, 323, 586, 603, 288, 268, 304, 482, 583, 802, 847, 882, 511, 690, 690, 690, 690, 690, 690,
  994, 730, 601, 601, 601, 601, 269, 269, 269, 269, 735, 753, 765, 765, 765, 765, 765, 662, 765,
  744, 744, 744, 744, 679, 636, 616, 562, 562, 562, 562, 562, 562, 917, 571, 583, 583, 583, 583,
  242, 242, 242, 242, 583, 591, 600, 600, 600, 600, 600, 662, 600, 591, 591, 591, 591, 562, 612,
  562,
];
const SEMI_BOLD: readonly number[] = [
  252, 321, 523, 644, 650, 1004, 663, 326, 373, 373, 540, 673, 319, 465, 319, 379, 660, 423, 623,
  636, 666, 612, 640, 576, 640, 640, 319, 329, 673, 673, 673, 543, 999, 728, 659, 737, 722, 605,
  588, 749, 746, 277, 580, 703, 565, 922, 759, 769, 645, 773, 652, 650, 660, 736, 728, 1020, 720,
  713, 652, 373, 379, 373, 481, 469, 351, 574, 624, 583, 624, 591, 389, 625, 612, 262, 262, 569,
  262, 900, 612, 609, 624, 624, 397, 549, 353, 612, 587, 839, 569, 588, 566, 455, 359, 455, 673, 0,
  0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
  252, 321, 583, 629, 749, 563, 316, 568, 612, 914, 460, 634, 673, 656, 664, 452, 458, 673, 454,
  463, 351, 614, 600, 319, 332, 324, 487, 634, 831, 870, 907, 543, 728, 728, 728, 728, 728, 728,
  1013, 737, 605, 605, 605, 605, 277, 277, 277, 277, 751, 759, 769, 769, 769, 769, 769, 673, 769,
  736, 736, 736, 736, 713, 658, 644, 574, 574, 574, 574, 574, 574, 913, 583, 591, 591, 591, 591,
  262, 262, 262, 262, 594, 612, 609, 609, 609, 609, 609, 673, 609, 612, 612, 612, 612, 588, 624,
  588,
];

/** The word a planned table shows in its header, whose room is counted in its width. */
export const PLANNED = 'Planned';

/** A part's box, from the block's top left corner, in board units. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The two handles that start a relation, at the block's left and right sides. */
export interface Handles {
  left: Box;
  right: Box;
}

/** A column's row: its box and its parts' boxes. `empty` and `unique` are the marks' pills, null for a
 * column without the mark; the icon's room is kept when there is none to show. */
export interface RowLayout {
  column: number;
  box: Box;
  icon: Box;
  name: Box;
  type: Box;
  empty: Box | null;
  unique: Box | null;
  handles: Handles;
}

/** A table's block: its size and its parts' boxes. `schema` is null for a table without; `planned` is the pill of a planned table; `purpose`
 * is null but at the level "all"; `more` is the line that says how many columns are not shown
 * (`hidden`), at the level "keys"; `add` the button that adds a column, across the bottom side. */
export interface TableLayout {
  width: number;
  height: number;
  header: Box;
  icon: Box;
  schema: Box | null;
  name: Box;
  planned: Box | null;
  purpose: Box | null;
  rows: RowLayout[];
  more: Box | null;
  hidden: number;
  handles: Handles;
  add: Box;
}

/** An enum's or a named type's block: its size, its header's parts and its rows (typeRows). */
export interface TypeLayout {
  width: number;
  height: number;
  header: Box;
  icon: Box;
  schema: Box | null;
  name: Box;
  rows: Box[];
}

/**
 * textWidth
 *
 * Args:    text; size: its size in board units; bold: whether it is semi-bold
 * Returns: its width, rounded up to the unit
 */
export function textWidth(text: string, size: number, bold: boolean): number {
  const widths = bold ? SEMI_BOLD : REGULAR;
  let total = 0;

  for (const letter of text) {
    const code = letter.codePointAt(0) ?? 0;
    total += widths[code - 32] ?? (code >= FIRST_SQUARE ? SQUARE_LETTER : OTHER_LETTER);
  }

  return Math.ceil((total * size) / 1000);
}

/** A schema as it is shown before a name: "auth.". */
export const schemaLabel = ({ schema }: Named): string => `${schema}.`;

/**
 * typeLabel
 *
 * Args:    column: one, or a named type
 * Returns: its type as its row says it, its length or precision in brackets
 */
export function typeLabel(column: Pick<ColumnDef, 'type' | 'size'>): string {
  return column.size === '' ? column.type : `${column.type}(${column.size})`;
}

/**
 * tableLayout
 *
 * Args:    table; level: its page's level of detail, used when the table has none of its own;
 *          linked: the columns a relation joins
 * Returns: its block's size and every part's box
 */
export function tableLayout(
  table: TableDef,
  level: Level,
  linked: ReadonlySet<number>,
): TableLayout {
  const own = table.level ?? level;
  const shown = table.columns.filter(
    (column) => own === 'all' || (own === 'keys' && (column.key || linked.has(column.id))),
  );
  const pill = table.state === 'planned' ? PILL_PAD * 2 + textWidth(PLANNED, 11, true) : 0;
  const wanted = shown.map(
    (column) =>
      PAD * 2 +
      ROW_ICON +
      GAP +
      textWidth(column.name, 13, column.key) +
      APART +
      typeWidth(column) +
      marksOf(column) * (PILL_GAP + PILL),
  );
  const room = schemaRoom(table);
  const header =
    PAD * 2 +
    HEADER_ICON +
    GAP +
    room +
    textWidth(table.name, 14, true) +
    (pill === 0 ? 0 : GAP + pill);
  const width = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, header, ...wanted));
  const first = HEADER + (own === 'all' ? PURPOSE : 0);
  const hidden = table.columns.length - shown.length;
  const more = own === 'keys' && hidden > 0;
  const moreAt = first + shown.length * ROW;
  const height = moreAt + (more ? MORE : 0);
  const nameAt = PAD + HEADER_ICON + GAP + room;

  return {
    width,
    height,
    header: { x: 0, y: 0, width, height: HEADER },
    icon: iconIn(0, HEADER, HEADER_ICON),
    schema: schemaBox(room, HEADER),
    name: {
      x: nameAt,
      y: 0,
      width: width - nameAt - PAD - (pill === 0 ? 0 : GAP + pill),
      height: HEADER,
    },
    planned:
      pill === 0
        ? null
        : { x: width - PAD - pill, y: (HEADER - PILL) / 2, width: pill, height: PILL },
    purpose: own === 'all' ? { x: PAD, y: HEADER, width: width - PAD * 2, height: PURPOSE } : null,
    rows: shown.map((column, at) => rowLayout(column, first + at * ROW, width)),
    more: more
      ? {
          x: PAD + ROW_ICON + GAP,
          y: moreAt,
          width: width - PAD * 2 - ROW_ICON - GAP,
          height: MORE,
        }
      : null,
    hidden,
    handles: handlesAt(HEADER / 2, width),
    add: { x: (width - ADD) / 2, y: height - ADD / 2, width: ADD, height: ADD },
  };
}

// A column's row, its top at `y`: the marks at its right end, the type before them, the name in what
// is left
function rowLayout(column: ColumnDef, y: number, width: number): RowLayout {
  let end = width - PAD;
  const pill = (shown: boolean): Box | null => {
    if (!shown) {
      return null;
    }

    end -= PILL;
    const box = { x: end, y: y + (ROW - PILL) / 2, width: PILL, height: PILL };
    end -= PILL_GAP;

    return box;
  };
  const unique = pill(column.unique);
  const empty = pill(column.empty);
  const type = typeWidth(column);
  const nameAt = PAD + ROW_ICON + GAP;

  return {
    column: column.id,
    box: { x: 0, y, width, height: ROW },
    icon: iconIn(y, ROW, ROW_ICON),
    name: { x: nameAt, y, width: end - type - APART - nameAt, height: ROW },
    type: { x: end - type, y, width: type, height: ROW },
    empty,
    unique,
    handles: handlesAt(y + ROW / 2, width),
  };
}

function typeWidth(column: ColumnDef): number {
  return Math.min(MAX_TYPE, textWidth(typeLabel(column), 12, false));
}

function marksOf(column: ColumnDef): number {
  return (column.empty ? 1 : 0) + (column.unique ? 1 : 0);
}

// An icon at the start of a row, centred in its height
function iconIn(y: number, height: number, side: number): Box {
  return { x: PAD, y: y + (height - side) / 2, width: side, height: side };
}

function handlesAt(middle: number, width: number): Handles {
  const box = (x: number): Box => ({
    x: x - HANDLE / 2,
    y: middle - HANDLE / 2,
    width: HANDLE,
    height: HANDLE,
  });

  return { left: box(0), right: box(width) };
}

/**
 * typeRows
 *
 * Args:    def: an enum or a named type
 * Returns: what its rows say: an enum's values; a named type's own type, then the first line of the
 *          check it keeps
 */
export function typeRows(def: TypeDef): string[] {
  return def.kind === 'enum'
    ? def.values.map(({ name }) => name)
    : [typeLabel(def), ...(def.check === '' ? [] : [def.check.split('\n')[0] ?? ''])];
}

/**
 * typeLayout
 *
 * Args:    def: an enum or a named type; level: its page's level of detail: its rows are shown at "all"
 *          alone
 * Returns: its block's size and its parts' boxes
 */
export function typeLayout(def: TypeDef, level: Level): TypeLayout {
  const rows = level === 'all' ? typeRows(def) : [];
  const room = schemaRoom(def);
  const width = Math.min(
    MAX_WIDTH,
    Math.max(
      ENUM_MIN_WIDTH,
      PAD * 2 + HEADER_ICON + GAP + room + textWidth(def.name, 13, true),
      ...rows.map((row) => PAD * 2 + textWidth(row, 13, false)),
    ),
  );
  const nameAt = PAD + HEADER_ICON + GAP + room;

  return {
    width,
    height: ENUM_HEADER + rows.length * ENUM_ROW,
    header: { x: 0, y: 0, width, height: ENUM_HEADER },
    icon: iconIn(0, ENUM_HEADER, HEADER_ICON),
    schema: schemaBox(room, ENUM_HEADER),
    name: { x: nameAt, y: 0, width: width - nameAt - PAD, height: ENUM_HEADER },
    rows: rows.map((_, at) => ({
      x: 0,
      y: ENUM_HEADER + at * ENUM_ROW,
      width,
      height: ENUM_ROW,
    })),
  };
}

// The room a schema takes before the name, in a smaller size, the space between them included; its box
function schemaRoom(called: Named): number {
  return called.schema === ''
    ? 0
    : Math.min(MAX_SCHEMA, textWidth(schemaLabel(called), SCHEMA_SIZE, false)) + SCHEMA_GAP;
}

function schemaBox(room: number, height: number): Box | null {
  return room === 0 ? null : { x: PAD + HEADER_ICON + GAP, y: 0, width: room - SCHEMA_GAP, height };
}

/** What of a table is at a point: a handle that starts a relation (of a column, or of the whole table
 * when `column` is null), a column's part, the header's, the purpose or the line of hidden columns. */
export type TablePart =
  | { part: 'handle'; column: number | null; side: 'left' | 'right' }
  | { part: 'icon' | 'name' | 'type' | 'empty' | 'unique' | 'row'; column: number }
  | { part: 'header' | 'title' | 'purpose' | 'more' | 'add' };

/**
 * partAt
 *
 * Args:    layout: a table's; x, y: a point from the block's top left corner; handles: whether the
 *          handles and the add button, which reach past the sides, are there to be met (a table
 *          pointed at shows them, another does not)
 * Returns: the smallest part there, null outside the block
 */
export function partAt(
  layout: TableLayout,
  x: number,
  y: number,
  handles: boolean,
): TablePart | null {
  const within = (box: Box | null): boolean =>
    box !== null && x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

  if (handles) {
    for (const [column, { left, right }] of [
      [null, layout.handles] as const,
      ...layout.rows.map((row) => [row.column, row.handles] as const),
    ]) {
      if (within(left) || within(right)) {
        return { part: 'handle', column, side: within(left) ? 'left' : 'right' };
      }
    }

    if (within(layout.add)) {
      return { part: 'add' };
    }
  }

  const row = layout.rows.find(({ box }) => within(box));

  if (row !== undefined) {
    const part =
      (['icon', 'name', 'type', 'empty', 'unique'] as const).find((name) => within(row[name])) ??
      'row';

    return { part, column: row.column };
  }

  if (within(layout.header)) {
    return { part: within(layout.name) ? 'title' : 'header' };
  }

  if (within(layout.purpose)) {
    return { part: 'purpose' };
  }

  return within(layout.more) ? { part: 'more' } : null;
}

/**
 * middleOf
 *
 * Args:    layout: a table's; column: one of its columns
 * Returns: how far down the block its row's middle is; the header's for a column not shown
 */
export function middleOf(layout: TableLayout, column: number): number {
  const row = layout.rows.find((one) => one.column === column);

  return row === undefined ? HEADER / 2 : row.box.y + ROW / 2;
}

/** A table's block on the board, and the column a relation holds there. */
export interface PlacedColumn {
  x: number;
  y: number;
  layout: TableLayout;
  column: number;
}

/** Where an end of a relation is: on which side of its table, how far down it (0 to 1), and the board
 * point there. */
export interface RelationEnd {
  side: number;
  at: number;
  x: number;
  y: number;
}

/**
 * relationEnds
 *
 * Args:    from, to: the relation's two tables with its column in each
 * Returns: its two ends, each at the middle of its column's row, on the sides that face each other;
 *          both on the right when the tables overlap from left to right, or are one
 */
export function relationEnds(
  from: PlacedColumn,
  to: PlacedColumn,
): { start: RelationEnd; end: RelationEnd } {
  const right = ({ x, layout }: PlacedColumn): number => x + layout.width;
  const [out, into] =
    right(from) <= to.x
      ? [SIDE_E, SIDE_W]
      : right(to) <= from.x
        ? [SIDE_W, SIDE_E]
        : [SIDE_E, SIDE_E];
  const end = (placed: PlacedColumn, side: number): RelationEnd => {
    const middle = middleOf(placed.layout, placed.column);

    return {
      side,
      at: middle / placed.layout.height,
      x: side === SIDE_E ? right(placed) : placed.x,
      y: placed.y + middle,
    };
  };

  return { start: end(from, out), end: end(to, into) };
}
