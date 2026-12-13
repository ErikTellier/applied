// The size of a Database page's blocks, from their definitions (docs/specs/database-editor.md,
// "The size of a block"): a table's height follows its columns and its width its widest row
// (280 at least), an enum's its values. The engine sets a brick's width and height from these with
// each edit, so the server, the chunks and the preview know the block's true box. The geometry is
// workbench's (`apps/front/src/dbml/canvas/layout.ts`) and the drawing's (`board/table-blocks.ts`);
// the server computes the same sizes with Inter's own widths (crates/applied-server/src/
// diagram_rules/layout.rs).
import { footerSummary, isIndexed } from './database-indexes.js';
import type { ColumnDef, Detail, EnumDef, TableDef } from './database-model.js';
import { fullName, type ViewDef } from './database-views.js';
import { footerBadges, type FooterBadge } from './database-routines.js';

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
/**
 * The footer of a table with indexes or checks (docs/specs/database-indexes.md, items 11–13): its
 * line across the card, its padding above and below its lines, and a line's height. Folded, it
 * holds one line, its summary; unfolded (drawn by the overlay), a line per index and check.
 */
export const FOOTER_LINE = 1;
export const FOOTER_PADDING_Y = 6;
export const FOOTER_ROW = 26;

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
 * Args:    column: a column; indexed: whether it is a part of one of its table's indexes
 * Returns: the short flags its row shows before its type, in order: AI (auto-increment), GEN
 *          (generated), NN (not null, for a column that is not a key), CK (a check) and IX (in an
 *          index; docs/specs/database-indexes.md, item 10)
 */
export function flagsOf(column: ColumnDef, indexed = false): string[] {
  const flags: string[] = [];

  if (column.increment !== null) {
    flags.push('AI');
  }

  if (column.generated) {
    flags.push('GEN');
  }

  if (column.notNull && !column.pk) {
    flags.push('NN');
  }

  if (column.check !== null) {
    flags.push('CK');
  }

  if (indexed) {
    flags.push('IX');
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
 * Args:    column: a column; measure: the font's widths; indexed: whether it is in an index
 * Returns: the width its row needs whole: its padding, the badge's column, its name, its flags
 *          and its type, with the gaps between them
 */
export function columnWidth(column: ColumnDef, measure: BlockTextMeasure, indexed = false): number {
  const flags = flagsOf(column, indexed);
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

/**
 * footerHeight
 *
 * Args:    lines: the footer's lines (1 folded; its indexes and checks unfolded), 0 for none
 * Returns: its height: its line across the card, its padding and its lines; 0 with no line
 */
export function footerHeight(lines: number): number {
  return lines > 0 ? FOOTER_LINE + FOOTER_PADDING_Y * 2 + lines * FOOTER_ROW : 0;
}

/**
 * footerTop
 *
 * Args:    table: a definition
 * Returns: the top of its footer (its line across the card) from the block's top: under its rows
 *          and its band of badges (docs/specs/database-routines.md, item 14), when it has one
 */
export function footerTop(table: TableDef): number {
  return (
    BLOCK_BORDER +
    BLOCK_HEADER +
    rowsHeight(shownColumns(table).length, ROW_HEIGHT) +
    (shownBadges(table).length > 0 ? FOOTER_HEIGHT : 0)
  );
}

/**
 * footerLineWidth
 *
 * Args:    text: a footer line's text in the type's font; measure: the font's widths
 * Returns: the width the line needs: a row's padding, the glyph in the badge's column, the text
 */
export function footerLineWidth(text: string, measure: BlockTextMeasure): number {
  return ROW_PADDING * 2 + BADGE_COLUMN + CELL_GAP + measure(text, 'type');
}

/**
 * headerWidth
 *
 * Args:    name: a block's name; measure: the font's widths; detail: its level
 * Returns: the width its header needs: its padding, its icon, the gap and its name, and the room
 *          of its `+n` pill below full
 */
export function headerWidth(
  name: string,
  measure: BlockTextMeasure,
  detail: Detail = 'full',
): number {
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
 * Returns: its block's height: its header, the rows its level shows and, at full, its band of
 *          badges and its folded footer
 */
export function tableHeight(table: TableDef): number {
  return (
    BLOCK_BORDER * 2 +
    BLOCK_HEADER +
    rowsHeight(shownColumns(table).length, ROW_HEIGHT) +
    (shownBadges(table).length > 0 ? FOOTER_HEIGHT : 0) +
    footerHeight(shownSummary(table) === '' ? 0 : 1)
  );
}

/**
 * shownBadges
 *
 * Args:    table: a definition
 * Returns: the badges of its band (docs/specs/database-routines.md, item 14) its level shows:
 *          all at full, none below (Keys and Name only show their rows alone)
 */
export function shownBadges(table: TableDef): FooterBadge[] {
  return (table.detail ?? 'full') === 'full' ? footerBadges(table) : [];
}

/**
 * shownSummary
 *
 * Args:    table: a definition
 * Returns: its folded footer's summary (docs/specs/database-indexes.md, item 11) its level
 *          shows: at full, else '' (no footer)
 */
export function shownSummary(table: TableDef): string {
  return (table.detail ?? 'full') === 'full' ? footerSummary(table) : '';
}

/**
 * blockWidth
 *
 * Args:    inner: the width a block's content needs
 * Returns: the block's width: 280 at least, on the grid of 8
 */
export function blockWidth(inner: number): number {
  return Math.max(BLOCK_MIN_WIDTH, Math.ceil(inner / 8) * 8);
}

/**
 * tableSize
 *
 * Args:    table: a definition; measure: the font's widths
 * Returns: its block's width (its widest row, its footer's summary or its header, with the
 *          body's padding and the border, 280 at least, on the grid of 8) and height (its header,
 *          its rows and its folded footer when it has indexes or checks)
 */
export function tableSize(
  table: TableDef,
  measure: BlockTextMeasure,
): { width: number; height: number } {
  const summary = footerSummary(table);
  const rows = table.columns.reduce(
    (widest, column) => Math.max(widest, columnWidth(column, measure, isIndexed(table, column.id))),
    summary === '' ? 0 : footerLineWidth(summary, measure),
  );
  const badges = footerBadges(table);
  // The width of every column, whatever the level: a level changes the height alone
  const inner = Math.max(
    rows + (BODY_PADDING_X + BLOCK_BORDER) * 2,
    headerWidth(fullName(table.schema, table.name), measure, detailOf(table)) + BLOCK_BORDER * 2,
    footerWidth(badges, measure),
  );

  return { width: blockWidth(inner), height: tableHeight(table) };
}

/** A table's footer (docs/specs/database-routines.md, item 14): its height, its padding at the
 * sides, a badge's padding, icon and the gap after it, and the gap between two badges. */
export const FOOTER_HEIGHT = 28;
export const FOOTER_PADDING = 12;
export const FOOTER_BADGE_PADDING = 6;
export const FOOTER_ICON = 11;
export const FOOTER_ICON_GAP = 4;
export const FOOTER_GAP = 6;

/**
 * footerBadgeWidth
 *
 * Args:    badge: a footer's badge; measure: the font's widths
 * Returns: its pill's width: its padding, its icon, the gap and its label in the flags' font
 */
export function footerBadgeWidth(badge: FooterBadge, measure: BlockTextMeasure): number {
  return FOOTER_BADGE_PADDING * 2 + FOOTER_ICON + FOOTER_ICON_GAP + measure(badge.label, 'flag');
}

/**
 * footerWidth
 *
 * Args:    badges: a table's footer's; measure: the font's widths
 * Returns: the width the footer needs inside the block's border: its padding, its badges and the
 *          gaps between them; 0 with no badge
 */
export function footerWidth(badges: readonly FooterBadge[], measure: BlockTextMeasure): number {
  if (badges.length === 0) {
    return 0;
  }

  const sum = badges.reduce((total, badge) => total + footerBadgeWidth(badge, measure), 0);
  return BLOCK_BORDER * 2 + FOOTER_PADDING * 2 + sum + (badges.length - 1) * FOOTER_GAP;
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
    headerWidth(fullName(enumeration.schema, enumeration.name), measure, detailOf(enumeration)) +
      BLOCK_BORDER * 2,
  );
  const shown = detailOf(enumeration) === 'full' ? enumeration.values.length : 0;

  return {
    width: blockWidth(inner),
    height: BLOCK_BORDER * 2 + BLOCK_HEADER + rowsHeight(shown, VALUE_HEIGHT),
  };
}

/**
 * viewColumnWidth
 *
 * Args:    column: a view's column; measure: the font's widths
 * Returns: the width its row needs: a table column's with no flag (the badge column holds the
 *          source's link glyph)
 */
export function viewColumnWidth(
  column: { name: string; type: string },
  measure: BlockTextMeasure,
): number {
  return (
    ROW_PADDING * 2 +
    BADGE_COLUMN +
    CELL_GAP +
    measure(column.name, 'name') +
    CELL_GAP +
    measure(column.type, 'type')
  );
}

/**
 * viewSize
 *
 * Args:    view: a definition; measure: the font's widths
 * Returns: its block's width and height, a table's rule with the view's rows
 *          (docs/specs/database-schemas-views.md, "Sizes")
 */
export function viewSize(
  view: ViewDef,
  measure: BlockTextMeasure,
): { width: number; height: number } {
  const rows = view.columns.reduce(
    (widest, column) => Math.max(widest, viewColumnWidth(column, measure)),
    0,
  );
  const inner = Math.max(
    rows + (BODY_PADDING_X + BLOCK_BORDER) * 2,
    headerWidth(fullName(view.schema, view.name), measure) + BLOCK_BORDER * 2,
  );

  return {
    width: blockWidth(inner),
    height: BLOCK_BORDER * 2 + BLOCK_HEADER + rowsHeight(view.columns.length, ROW_HEIGHT),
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
