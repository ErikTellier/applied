// The size of a Database page's blocks, from their definitions (docs/specs/database-editor.md,
// "The size of a block"): a table's height follows its columns and its width its widest row
// (280 at least), an enum's its values. The engine sets a brick's width and height from these with
// each edit, so the server, the chunks and the preview know the block's true box. The geometry is
// workbench's (`apps/front/src/dbml/canvas/layout.ts`) and the drawing's (`board/table-blocks.ts`);
// the server computes the same sizes with Inter's own widths (crates/applied-server/src/
// diagram_rules/layout.rs).
import type { ColumnDef, Detail, EnumDef, TableDef } from './database-model.js';

/** A table's and an enum's least width. */
export const BLOCK_MIN_WIDTH = 280;
/** The card's border. */
export const BLOCK_BORDER = 1;
/** The header band's height. */
export const BLOCK_HEADER = 44;
/** The body's padding above and below the rows, and at their sides. */
export const BODY_PADDING_Y = 10;
export const BODY_PADDING_X = 8;
/** A column's row, and the gap between two rows. */
export const ROW_HEIGHT = 34;
export const ROW_GAP = 2;
/** An enum value's row. */
export const VALUE_HEIGHT = 30;
/** Inside a row: its padding, the badge's column, the gap between its cells. */
export const ROW_PADDING = 10;
export const BADGE_COLUMN = 22;
export const CELL_GAP = 10;
/** A flag's pill: its padding around its label, and the gap between two pills. */
export const FLAG_PADDING = 5;
export const FLAG_GAP = 4;
/** The header: its padding at the left and the right, its icon. */
export const HEADER_PADDING_LEFT = 16;
export const HEADER_PADDING_RIGHT = 14;
export const HEADER_ICON = 16;

/** The room kept at the header's right for the count of hidden rows (`+n`) on a table or an
 * enum that is not at full detail, whatever n: so a block's width never depends on its level's
 * rows, and a change of level never moves its right edge (docs/specs/database-detail-levels.md). */
export const HIDDEN_PILL_ROOM = 40;

/** The texts a block measures, each in its font: Inter at these sizes and weights. */
export type BlockFont = 'header' | 'name' | 'type' | 'flag';

/** The font of each text: its size in pixels and its weight. */
export const BLOCK_FONTS: Readonly<Record<BlockFont, { size: number; weight: number }>> = {
  header: { size: 14, weight: 500 },
  name: { size: 13, weight: 400 },
  type: { size: 12.5, weight: 400 },
  flag: { size: 10.5, weight: 600 },
};

/** Measures a text in a block's font, in board units. */
export type BlockTextMeasure = (text: string, font: BlockFont) => number;

/**
 * flagsOf
 *
 * Args:    column: a column
 * Returns: the short flags its row shows before its type, in order: AI (auto-increment), NN (not
 *          null, for a column that is not a key) and CK (a check)
 */
export function flagsOf(column: ColumnDef): string[] {
  const flags: string[] = [];

  if (column.increment !== null) {
    flags.push('AI');
  }

  if (column.notNull && !column.pk) {
    flags.push('NN');
  }

  if (column.check !== null) {
    flags.push('CK');
  }

  return flags;
}

/**
 * rowsHeight
 *
 * Args:    count: the rows; row: one row's height
 * Returns: the body's height for them: its padding, the rows and the gaps between them; 0 with no
 *          row (the block is its header alone)
 */
export function rowsHeight(count: number, row: number): number {
  return count > 0 ? BODY_PADDING_Y * 2 + count * row + (count - 1) * ROW_GAP : 0;
}

/**
 * rowTop
 *
 * Args:    index: a row's place; row: the rows' height
 * Returns: the row's top, from the block's top
 */
export function rowTop(index: number, row = ROW_HEIGHT): number {
  return BLOCK_BORDER + BLOCK_HEADER + BODY_PADDING_Y + index * (row + ROW_GAP);
}

/**
 * columnWidth
 *
 * Args:    column: a column; measure: the font's widths
 * Returns: the width its row needs whole: its padding, the badge's column, its name, its flags
 *          and its type, with the gaps between them
 */
export function columnWidth(column: ColumnDef, measure: BlockTextMeasure): number {
  const flags = flagsOf(column);
  const flagsWidth = flags.reduce(
    (total, flag, index) =>
      total + measure(flag, 'flag') + FLAG_PADDING * 2 + (index > 0 ? FLAG_GAP : 0),
    0,
  );

  return (
    ROW_PADDING * 2 +
    BADGE_COLUMN +
    CELL_GAP +
    measure(column.name, 'name') +
    CELL_GAP +
    (flags.length > 0 ? flagsWidth + CELL_GAP : 0) +
    measure(column.type, 'type')
  );
}

function headerWidth(name: string, measure: BlockTextMeasure, detail: Detail = 'full'): number {
  return (
    HEADER_PADDING_LEFT +
    HEADER_ICON +
    CELL_GAP +
    measure(name, 'header') +
    HEADER_PADDING_RIGHT +
    (detail === 'full' ? 0 : HIDDEN_PILL_ROOM)
  );
}

/**
 * detailOf
 *
 * Args:    definition: a table's or an enum's
 * Returns: its detail level (docs/specs/database-detail-levels.md, item 1): full when unset; an
 *          enum's keys is its header (an enum has no key)
 */
export function detailOf(definition: TableDef | EnumDef): Detail {
  const detail = definition.detail ?? 'full';
  return 'values' in definition && detail === 'keys' ? 'header' : detail;
}

// The rows shown of each definition read, kept with it (definitions are shared, never changed)
const shownKept = new WeakMap<TableDef, ColumnDef[]>();

/**
 * shownColumns
 *
 * Args:    table: a definition
 * Returns: the columns its block shows as rows, in order (docs/specs/database-detail-levels.md,
 *          item 1): all at full, none at header; at keys its primary keys, its unique columns and
 *          those a relation joins (`linked`). Kept by definition: never computed twice for one
 */
export function shownColumns(table: TableDef): ColumnDef[] {
  const detail = table.detail ?? 'full';

  if (detail === 'full') {
    return table.columns;
  }

  let shown = shownKept.get(table);

  if (shown === undefined) {
    const linked = new Set(table.linked ?? []);
    shown =
      detail === 'header'
        ? []
        : table.columns.filter((column) => column.pk || column.unique || linked.has(column.id));
    shownKept.set(table, shown);
  }

  return shown;
}

/**
 * hiddenCount
 *
 * Args:    definition: a table's or an enum's
 * Returns: how many of its columns or values its level hides: the `+n` of its header
 */
export function hiddenCount(definition: TableDef | EnumDef): number {
  if ('values' in definition) {
    return detailOf(definition) === 'full' ? 0 : definition.values.length;
  }

  return definition.columns.length - shownColumns(definition).length;
}

/**
 * headerAt
 *
 * Args:    height: a block's
 * Returns: the `at` of the header's middle on its sides: where a relation's end goes when its
 *          column's row is not shown (docs/specs/database-detail-levels.md, item 4)
 */
export function headerAt(height: number): number {
  return height > 0 ? Math.min((BLOCK_BORDER + BLOCK_HEADER / 2) / height, 1) : 0.5;
}

/**
 * tableHeight
 *
 * Args:    table: a definition
 * Returns: its block's height: its header and the rows its level shows
 */
export function tableHeight(table: TableDef): number {
  return BLOCK_BORDER * 2 + BLOCK_HEADER + rowsHeight(shownColumns(table).length, ROW_HEIGHT);
}

function blockWidth(inner: number): number {
  return Math.max(BLOCK_MIN_WIDTH, Math.ceil(inner / 8) * 8);
}

/**
 * tableSize
 *
 * Args:    table: a definition; measure: the font's widths
 * Returns: its block's width (its widest row or its header, with the body's padding and the
 *          border, 280 at least, on the grid of 8) and height (its header and its rows)
 */
export function tableSize(
  table: TableDef,
  measure: BlockTextMeasure,
): { width: number; height: number } {
  const rows = table.columns.reduce(
    (widest, column) => Math.max(widest, columnWidth(column, measure)),
    0,
  );
  // The width of every column, whatever the level: a level changes the height alone
  const inner = Math.max(
    rows + (BODY_PADDING_X + BLOCK_BORDER) * 2,
    headerWidth(table.name, measure, detailOf(table)) + BLOCK_BORDER * 2,
  );

  return { width: blockWidth(inner), height: tableHeight(table) };
}

/**
 * enumSize
 *
 * Args:    enumeration: a definition; measure: the font's widths
 * Returns: its block's width and height, as a table's with rows of VALUE_HEIGHT and no badge,
 *          flag or type
 */
export function enumSize(
  enumeration: EnumDef,
  measure: BlockTextMeasure,
): { width: number; height: number } {
  const rows = enumeration.values.reduce(
    (widest, value) => Math.max(widest, ROW_PADDING * 2 + measure(value.name, 'name')),
    0,
  );
  const inner = Math.max(
    rows + (BODY_PADDING_X + BLOCK_BORDER) * 2,
    headerWidth(enumeration.name, measure, detailOf(enumeration)) + BLOCK_BORDER * 2,
  );
  const shown = detailOf(enumeration) === 'full' ? enumeration.values.length : 0;

  return {
    width: blockWidth(inner),
    height: BLOCK_BORDER * 2 + BLOCK_HEADER + rowsHeight(shown, VALUE_HEIGHT),
  };
}

/**
 * rowAt
 *
 * Args:    y: a point's height from the block's top; count: its rows; row: their height
 * Returns: the index of the row under the point, or -1 in the header, the padding or a gap
 */
export function rowAt(y: number, count: number, row = ROW_HEIGHT): number {
  const inBody = y - rowTop(0, row);

  if (inBody < 0) {
    return -1;
  }

  const index = Math.floor(inBody / (row + ROW_GAP));
  const within = inBody - index * (row + ROW_GAP);

  return index < count && within < row ? index : -1;
}
