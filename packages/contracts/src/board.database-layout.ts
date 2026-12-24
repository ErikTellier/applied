// The boxes of a database page's blocks from their definitions (docs/specs/database-diagram.md): a
// name over a card, whose height follows its rows and whose width its widest one. One pure
// function gives the block's size and each part's box, so what is drawn, what is under the pointer
// and where a relation ends never disagree. The server computes the sizes and the rows' middles too
// (crates/applied-contracts/src/database_layout.rs), held by the same fixtures
// (fixtures/database.json).
//
// The letters' widths are a table written here rather than a font measured: the two sides then agree
// to the unit, whatever font a computer draws with.
import { SIDE_E, SIDE_W } from './board.arrow.js';
import type {
  ColumnDef,
  Level,
  Named,
  State,
  TableDef,
  TypeDef,
  ViewDef,
} from './board.database.js';

/** The parts' heights, the least and the most width, in board units, from the approved drawing (step
 * DB6). A block is its name, `HEADER` high, then its card: `EDGE` of line and room, its rows, `EDGE`
 * again. A block with no row to show is a card alone, `BARE` high, with its name in it. */
export const HEADER = 22;
export const EDGE = 5;
export const ROW = 26;
export const BARE = 30;
export const MIN_WIDTH = 232;
export const BARE_MIN_WIDTH = 140;
export const MAX_WIDTH = 520;
export const RADIUS = 8;

/** The letters' sizes, in board units: a name or a schema; a type, a mark, a state's word. */
export const NAME_SIZE = 12;
export const NOTE_SIZE = 11;

/** The side of an icon, of the "held once" mark, and the dot's of an enum's value. */
export const ICON = 14;
export const ONCE = 12;

/** The room between a row's type and its marks, and the width of the "may be empty" one, a letter. */
export const MARK_GAP = 5;
export const EMPTY = 6;

// The room at a row's sides, its card's line included; between its icon and its name; between its
// name and its type; between a name's icon and the name; the line the name is written on, over the card
const PAD = 11;
const GAP = 8;
const APART = 16;
const NAME_GAP = 5;
const NAME_LINE = 18;
// Between the signs at the right of a name (its triggers', its row rules'); before a key column's rank
const SIGN_GAP = 3;
const RANK_GAP = 4;
const MAX_TYPE = 240;
// The most room a schema takes before a name
const MAX_SCHEMA = 160;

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

/** The words a block shows at the right of its name, whose room is counted in its width. */
export const STATE_WORDS = { inPlace: '', planned: 'Planned', remove: 'To remove' } as const;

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

/** A column's row: its box and its parts' boxes. `empty` and `unique` are the marks', null for a column
 * without: the "held once" one before the type, the "?" after it. `rank` is its place in the primary key,
 * after its name, null when the table says no order for its key. */
export interface RowLayout {
  column: number;
  box: Box;
  icon: Box;
  name: Box;
  type: Box;
  empty: Box | null;
  unique: Box | null;
  rank: Box | null;
  handles: Handles;
}

/** The part of a block all of them have: its size, its `card`, and over it the line of its name (its icon, its
 * schema, null without one, its name, and its state's word, null for one in place), which is in the card
 * when there is no row to show. */
interface BlockLayout {
  width: number;
  height: number;
  card: Box;
  header: Box;
  icon: Box;
  schema: Box | null;
  name: Box;
  state: Box | null;
}

/** A table's block: at the right of its name, the signs that it has triggers and that its rows are filtered,
 * null for a table without (their room is then no part of its width); its rows, the two handles of the whole table, at its card's middle, and `add`, the
 * button that adds a column, across the bottom side. */
export interface TableLayout extends BlockLayout {
  triggers: Box | null;
  filtered: Box | null;
  rows: RowLayout[];
  handles: Handles;
  add: Box;
}

/** An enum's, a named type's or a view's block, and its rows (typeRows); at the right of a view's name, the sign
 * that it has triggers, null without any. */
export interface TypeLayout extends BlockLayout {
  triggers: Box | null;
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
  const signs = Number(table.triggers.length > 0) + Number(table.filtered);
  const block = blockLayout(
    table,
    shown.map(
      (column) =>
        PAD * 2 +
        ICON +
        GAP +
        textWidth(column.name, NAME_SIZE, column.key) +
        rankWidth(table, column) +
        APART +
        typeWidth(column) +
        (column.empty ? MARK_GAP + EMPTY : 0) +
        (column.unique ? MARK_GAP + ONCE : 0),
    ),
    signs,
  );
  const { width, height, card } = block;

  return {
    ...block,
    triggers: table.triggers.length > 0 ? signAt(block, 0) : null,
    filtered: table.filtered ? signAt(block, signs - 1) : null,
    rows: shown.map((column, at) => rowLayout(column, rowTop(at), width, rankWidth(table, column))),
    handles: handlesAt(card.y + card.height / 2, width),
    add: { x: (width - ADD) / 2, y: height - ADD / 2, width: ADD, height: ADD },
  };
}

// The box of a sign at the right of a block's name, by its place among them
const signAt = ({ name, header, card }: BlockLayout, at: number): Box =>
  iconIn(
    name.x + name.width + GAP + at * (ICON + SIGN_GAP),
    0,
    card.y === 0 ? header.height : NAME_LINE,
  );

/**
 * keyRank
 *
 * Args:    table; column: one of its columns' number
 * Returns: its place in the primary key, from 1, as its row shows it; 0 when the table says no order
 */
export const keyRank = ({ keyOrder }: Pick<TableDef, 'keyOrder'>, column: number): number =>
  keyOrder.indexOf(column) + 1;

function rankWidth(table: TableDef, { id }: ColumnDef): number {
  const rank = keyRank(table, id);

  return rank === 0 ? 0 : RANK_GAP + textWidth(String(rank), NOTE_SIZE, false);
}

// A block's card and the line of its name, for its rows' widths, one a row, and how many signs it has
function blockLayout(
  called: Named & { state: State },
  wanted: readonly number[],
  count = 0,
): BlockLayout {
  const signs = count === 0 ? 0 : GAP + count * (ICON + SIGN_GAP) - SIGN_GAP;
  const bare = wanted.length === 0;
  const schema =
    called.schema === ''
      ? 0
      : Math.min(MAX_SCHEMA, textWidth(schemaLabel(called), NAME_SIZE, false));
  const word = STATE_WORDS[called.state];
  const said = word === '' ? 0 : textWidth(word, NOTE_SIZE, false);
  // Over the card the name begins at the card's side; in it, where a row does
  const from = bare ? PAD : 0;
  const nameAt = from + ICON + NAME_GAP + schema;
  // A medium name is counted as a semi-bold one, a little wider
  const header =
    nameAt + textWidth(called.name, NAME_SIZE, true) + signs + (said === 0 ? 0 : GAP + said) + from;
  const width = Math.min(MAX_WIDTH, Math.max(bare ? BARE_MIN_WIDTH : MIN_WIDTH, header, ...wanted));
  const line = bare ? BARE : NAME_LINE;
  const height = bare ? BARE : HEADER + EDGE * 2 + wanted.length * ROW;
  const box = (x: number, wide: number): Box => ({ x, y: 0, width: wide, height: line });

  return {
    width,
    height,
    card: bare ? box(0, width) : { x: 0, y: HEADER, width, height: height - HEADER },
    header: { x: 0, y: 0, width, height: bare ? BARE : HEADER },
    icon: iconIn(from, 0, line),
    schema: schema === 0 ? null : box(from + ICON + NAME_GAP, schema),
    name: box(nameAt, width - nameAt - from - signs - (said === 0 ? 0 : GAP + said)),
    state: said === 0 ? null : box(width - from - said, said),
  };
}

// The top of a card's row
const rowTop = (at: number): number => HEADER + EDGE + at * ROW;

// A column's row, its top at `y`: its type at the right between its marks, the name in what is left
function rowLayout(column: ColumnDef, y: number, width: number, ranked: number): RowLayout {
  const type = typeWidth(column);
  let end = width - PAD;
  let empty: Box | null = null;
  let unique: Box | null = null;

  if (column.empty) {
    empty = { x: end - EMPTY, y, width: EMPTY, height: ROW };
    end -= EMPTY + MARK_GAP;
  }

  end -= type;
  const said = { x: end, y, width: type, height: ROW };

  if (column.unique) {
    end -= MARK_GAP + ONCE;
    unique = { x: end, y: y + (ROW - ONCE) / 2, width: ONCE, height: ONCE };
  }

  const nameAt = PAD + ICON + GAP;
  const room = end - APART - nameAt - ranked;
  const rankAt = nameAt + Math.min(room, textWidth(column.name, NAME_SIZE, column.key)) + RANK_GAP;

  return {
    column: column.id,
    box: { x: 0, y, width, height: ROW },
    icon: iconIn(PAD, y, ROW),
    name: { x: nameAt, y, width: room, height: ROW },
    type: said,
    empty,
    unique,
    rank: ranked === 0 ? null : { x: rankAt, y, width: ranked - RANK_GAP, height: ROW },
    handles: handlesAt(y + ROW / 2, width),
  };
}

function typeWidth(column: ColumnDef): number {
  return Math.min(MAX_TYPE, textWidth(typeLabel(column), NOTE_SIZE, false));
}

// An icon at `x`, centred in the height of a line
function iconIn(x: number, y: number, height: number): Box {
  return { x, y: y + (height - ICON) / 2, width: ICON, height: ICON };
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

/** A row of a block without columns to join: what it says, and at its right, in small, what goes with it;
 * and what it is: a value of an enum, what a named type is made of, or what a view reads, its condition, one
 * of its columns; whether that one may be empty. */
export interface TypeRow {
  text: string;
  note: string;
  empty?: boolean;
  of: 'value' | 'base' | 'reads' | 'condition' | 'column';
}

/**
 * typeRows
 *
 * Args:    def: an enum, a named type or a view
 * Returns: its rows: an enum's values; the type a named type is made of with the first line of the check
 *          it keeps; what a view reads, the first line of its condition when it has one, then its own
 *          columns with their types
 */
export function typeRows(def: TypeDef | ViewDef): TypeRow[] {
  const first = (text: string): string => text.split('\n')[0] ?? '';

  switch (def.kind) {
    case 'enum':
      return def.values.map(({ name }) => ({ text: name, note: '', of: 'value' }));
    case 'type':
      return [{ text: typeLabel(def), note: first(def.check), of: 'base' }];
    case 'view':
      return [
        { text: def.reads.join(', '), note: '', of: 'reads' },
        ...(def.condition === ''
          ? []
          : [{ text: first(def.condition), note: '', of: 'condition' } as const]),
        ...def.columns.map((column): TypeRow => ({
          text: column.name,
          note: typeLabel(column),
          empty: column.empty,
          of: 'column',
        })),
      ];
  }
}

/**
 * typeLayout
 *
 * Args:    def: an enum, a named type or a view; level: its page's level of detail: its rows are shown at
 *          "all" alone
 * Returns: its block's size and its parts' boxes
 */
export function typeLayout(def: TypeDef | ViewDef, level: Level): TypeLayout {
  const rows = level === 'all' ? typeRows(def) : [];
  const triggers = def.kind === 'view' && def.triggers.length > 0;
  const block = blockLayout(
    def,
    rows.map(
      ({ text, note, empty = false }) =>
        PAD * 2 +
        ICON +
        GAP +
        textWidth(text, NAME_SIZE, false) +
        (note === '' ? 0 : APART + textWidth(note, NOTE_SIZE, false)) +
        (empty ? MARK_GAP + EMPTY : 0),
    ),
    Number(triggers),
  );

  return {
    ...block,
    triggers: triggers ? signAt(block, 0) : null,
    rows: rows.map((_, at) => ({ x: 0, y: rowTop(at), width: block.width, height: ROW })),
  };
}

/** What of a table is at a point: a handle that starts a relation (of a column, or of the whole table
 * when `column` is null), a column's part, the name's line, the name on it, or the card around its rows. */
export type TablePart =
  | { part: 'handle'; column: number | null; side: 'left' | 'right' }
  | { part: 'icon' | 'name' | 'type' | 'empty' | 'unique' | 'row'; column: number }
  | { part: 'header' | 'title' | 'card' | 'add' };

/**
 * partAt
 *
 * Args:    layout: a table's; x, y: a point from the block's top left corner; handles: whose handles are
 *          shown, a column's or the whole table's (null), and with them the button that adds a column:
 *          they reach past the sides, and only what is shown is met. Undefined for none
 * Returns: the smallest part there, null outside the block
 */
export function partAt(
  layout: TableLayout,
  x: number,
  y: number,
  handles?: { column: number | null },
): TablePart | null {
  const within = (box: Box | null): boolean =>
    box !== null && x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height;

  if (handles) {
    const row = layout.rows.find(({ column }) => column === handles.column);
    const { left, right } = (row ?? layout).handles;

    if (within(left) || within(right)) {
      return {
        part: 'handle',
        column: row?.column ?? null,
        side: within(left) ? 'left' : 'right',
      };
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

  return within(layout.card) ? { part: 'card' } : null;
}

/**
 * middleOf
 *
 * Args:    layout: a table's; column: one of its columns
 * Returns: how far down the block its row's middle is; its card's for a column not shown
 */
export function middleOf(layout: TableLayout, column: number): number {
  const box = layout.rows.find((one) => one.column === column)?.box ?? layout.card;

  return box.y + box.height / 2;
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
