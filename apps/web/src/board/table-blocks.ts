// A Database page's blocks, their geometry (docs/specs/database-editor.md, Front: Drawing): a
// table and an enum (and a sequence and a routine, docs/specs/database-routines.md) are each one brick whose text is its definition (diagrams/database-model.ts),
// drawn whole from it. This lays a block out from its definition: where its header's icon and
// name lie, and for each of its rows where the badge, the name, the flags' pills and the type lie,
// which rows are the timestamps kept apart, with the colours and sizes the blocks are drawn with,
// taken from workbench's database diagram (its dbml/canvas layout). The rows' places come from
// diagrams/database-layout.ts (`rowTop` and its constants), which also gives the blocks' sizes, so
// the drawing and the box the editor sets always agree. Pure, and apart from PixiJS: the texts'
// layout (text-layout.ts) and the blocks' layer (board-blocks.ts) both read it, so a row's texts
// and the pills and badge under them always agree, and it is unit tested without a GPU. A block's
// layout is kept by its text and width (a small cache), so a definition is parsed once a version.
import {
  BADGE_COLUMN,
  BLOCK_BORDER,
  BLOCK_FONTS,
  BLOCK_HEADER,
  BODY_PADDING_X,
  CELL_GAP,
  detailOf,
  FLAG_GAP,
  FLAG_PADDING,
  flagsOf,
  FOOTER_LINE,
  FOOTER_PADDING_Y,
  FOOTER_ROW,
  footerTop,
  FOOTER_GAP,
  FOOTER_PADDING,
  footerBadgeWidth,
  HEADER_ICON,
  HEADER_PADDING_LEFT,
  HEADER_PADDING_RIGHT,
  HIDDEN_PILL_ROOM,
  hiddenCount,
  ROW_HEIGHT,
  ROW_PADDING,
  rowsHeight,
  rowTop,
  shownBadges,
  shownColumns,
  shownSummary,
  VALUE_HEIGHT,
  type BlockTextMeasure,
} from '../diagrams/database-layout.js';
import { SQL_TYPES } from '../diagrams/columns.js';
import {
  checkName,
  checksOf,
  indexesOf,
  indexName,
  indexParts,
  isIndexed,
} from '../diagrams/database-indexes.js';
import {
  blankColumn,
  readEnum,
  readTable,
  type ColumnDef,
  type EnumDef,
  type TableDef,
} from '../diagrams/database-model.js';
import { readView } from '../diagrams/database-views.js';
import { readRoutine, readSequence, type FooterBadge } from '../diagrams/database-routines.js';
import {
  languagePillWidth,
  routineRows,
  sequenceRows,
  type LabelRow,
} from '../diagrams/database-routines-layout.js';

/** The roles of a Database page's bricks (diagrams/database.ts), repeated here for the engine. */
export const BLOCK_TABLE = 1;
export const BLOCK_GROUP = 5;
export const BLOCK_ENUM = 6;
/** A view (docs/specs/database-schemas-views.md): a card as a table's, drawn from its definition. */
export const BLOCK_VIEW = 8;
/**
 * The roles retired by docs/specs/database-editor.md (a table's header, a column and an enum's
 * value as bricks of their own), kept as names so the code that still meets them reads; they are
 * drawn as plain bricks, never as blocks.
 */
export const BLOCK_TABLE_NAME = 2;
export const BLOCK_COLUMN = 3;
export const BLOCK_ENUM_VALUE = 7;
/** A sequence and a function or procedure (docs/specs/database-routines.md), blocks as an enum is. */
export const BLOCK_SEQUENCE = 10;
export const BLOCK_ROUTINE = 11;

/**
 * isBlockRole
 *
 * Args:    role: a brick's role on a diagram page
 * Returns: whether the brick is drawn as a block of its own rather than as its rectangle: a
 *          table, an enum (each drawn whole from its definition) or a group (a relation is an
 *          arrow, drawn by the arrows)
 */
export function isBlockRole(role: number): boolean {
  return role === BLOCK_GROUP || isCardRole(role);
}

/**
 * isCardRole
 *
 * Args:    role: a brick's role on a diagram page
 * Returns: whether the brick is a card drawn from its definition, a table, an enum, a sequence
 *          or a routine: its text is JSON, never drawn as a text, and never a frame's title
 */
export function isCardRole(role: number): boolean {
  return (
    role === BLOCK_TABLE ||
    role === BLOCK_ENUM ||
    role === BLOCK_VIEW ||
    role === BLOCK_SEQUENCE ||
    role === BLOCK_ROUTINE
  );
}

/** A card's corners, its border's width, and a row's band's corners, in board units. */
export const CARD_RADIUS = 12;
export const CARD_BORDER = BLOCK_BORDER;
export const ROW_RADIUS = 6;

/** A group's corners, and its tab's padding beside its name. */
export const GROUP_RADIUS = 16;
export const TAB_PADDING = 8;

/** A badge's size and corners; its glyph, drawn in its middle, in board units. */
export const BADGE_SIZE = 18;
export const BADGE_RADIUS = 5;
export const BADGE_ICON = 11;

/** The flags' pills: their height and corners. */
export const PILL_HEIGHT = 17;
export const PILL_RADIUS = 4;

/** The texts' sizes: a header's name, a column's name and type, a flag, the U of a badge. */
export const HEADER_FONT = BLOCK_FONTS.header.size;
export const NAME_FONT = BLOCK_FONTS.name.size;
export const TYPE_FONT = BLOCK_FONTS.type.size;
export const FLAG_FONT = BLOCK_FONTS.flag.size;
export const BADGE_FONT = 11;
export const GROUP_FONT = 12;

/** The line a row's texts are centred in, in board units. */
export const ROW_LINE = 18;

/** Under this zoom the rows' texts are drawn as bars; under the next, a table is its header. */
export const BARS_BELOW = 0.5;
export const HEADER_ONLY_BELOW = 0.2;

/** A text's bar under BARS_BELOW: its height and corners. */
export const BAR_HEIGHT = 6;

/**
 * The colours of the blocks, 0xRRGGBB: the card and its border, the ink of a name, the grey of a
 * type and of the flags, a foreign key's badge, a unique column's badge, the hover band, a bar,
 * and the accent a selected column's band is tinted with (the selection's, selection-overlay.ts).
 */
export const CARD_FILL = 0xffffff;
export const CARD_LINE = 0xe4e4e7;
export const NAME_INK = 0x18181b;
export const MUTED = 0x71717a;
export const FOREIGN_BADGE = 0x52525b;
export const UNIQUE_BADGE = 0xa1a1aa;
export const HOVER_BAND = 0xf4f4f5;
export const BAR_GREY = 0xd4d4d8;
export const ACCENT = 0x2563eb;

/** The share of the accent a selected column's band and its line take. */
export const SELECTED_TINT = 0.12;
export const SELECTED_LINE_TINT = 0.45;

/**
 * The texts' tones past the bricks' eight colours (an index of BRICK_TEXT_COLORS below 8): white,
 * a name's ink and the grey of a type. The glyph shader and the HTML texts hold them after the
 * eight (palette-glsl.ts, html-texts.ts).
 */
export const TONE_WHITE = 8;
export const TONE_INK = 9;
export const TONE_MUTED = 10;
export const TONE_PALE = 11;
export const BLOCK_TONES = [0xffffff, NAME_INK, MUTED, 0xe8eaee] as const;

/** The columns kept apart at the end of a table, as bookkeeping. */
const TIMESTAMPS = new Set(['created_at', 'updated_at', 'deleted_at']);

/** The share of a table's colour a timestamps' band, a group's area, border and tab take. */
export const STAMP_TINT = 0.04;
export const GROUP_TINT = 0.06;
export const GROUP_LINE_TINT = 0.3;
export const TAB_TINT = 0.12;

/** The default icons: a table's and an enum's (Lucide's names, docs/specs/icon-library.md). */
export const TABLE_ICON = 'table';
export const ENUM_ICON = 'list';
export const KEY_ICON = 'key-round';
export const LINK_ICON = 'link';
/** The footer's glyphs (docs/specs/database-indexes.md, items 11 and 12): an index, a check. */
export const INDEX_ICON = 'arrow-down-wide-narrow';
export const CHECK_ICON = 'shield-check';
/** A view's icon and a materialized view's (docs/specs/database-schemas-views.md, item 8). */
export const VIEW_ICON = 'eye';
export const MATERIALIZED_ICON = 'layers';

/** A view's outline: its width, dashed for a view, solid for a materialized view. */
export const VIEW_LINE = 1.5;
export const MATERIALIZED_LINE = 2;
/** A sequence's, a function's and a procedure's icons (docs/specs/database-routines.md). */
export const SEQUENCE_ICON = 'list-ordered';
export const FUNCTION_ICON = 'square-function';
export const PROCEDURE_ICON = 'square-play';

/** A badge's kind: none, a primary key, a foreign key, a unique column. */
export const BADGE_NONE = 0;
export const BADGE_KEY = 1;
export const BADGE_LINK = 2;
export const BADGE_UNIQUE = 3;

/**
 * Pill
 *
 * Usage:  a flag's pill in a row: its label, its left edge from the row's and its width.
 */
export interface Pill {
  label: string;
  x: number;
  width: number;
}

/**
 * ColumnParts
 *
 * Usage:  a row laid out, every place from the row's left edge in board units: the badge its
 *         column asks for (a foreign key is set by the relations, not by the definition), the
 *         name and the type as shown (cut with "…" when the row is narrow) with their places and
 *         widths, the flags' pills, whether the type names an enum (not an SQL type)
 *         and whether the column is a timestamp.
 */
export interface ColumnParts {
  badge: number;
  name: string;
  nameX: number;
  nameWidth: number;
  type: string;
  typeX: number;
  typeWidth: number;
  pills: Pill[];
  enumType: boolean;
  timestamp: boolean;
  /** A label drawn grey rather than in ink: a default value, a function's return row. */
  muted?: boolean;
}

/**
 * FooterBadgeParts
 *
 * Usage:  a badge of a table's footer laid out (docs/specs/database-routines.md, item 14): what it
 *         is, its icon and label, its left edge from the block's and its width.
 */
export interface FooterBadgeParts extends FooterBadge {
  x: number;
  width: number;
}

/**
 * FooterParts
 *
 * Usage:  a table's footer laid out: its band's top from the block's top (FOOTER_HEIGHT high, to
 *         the inside of the bottom border) and its badges.
 */
export interface FooterParts {
  top: number;
  badges: FooterBadgeParts[];
}

/**
 * HeaderParts
 *
 * Usage:  a block's header laid out, from the block's left edge: its icon's left edge and its
 *         name as shown, its start and its width.
 */
export interface HeaderParts {
  iconX: number;
  nameX: number;
  name: string;
  nameWidth: number;
  /** The schema's prefix shown before the name (`billing.`), '' for the default schema, and its
   * left edge; the name then starts at nameX, after it. */
  prefix: string;
  prefixX: number;
}

/**
 * BlockRow
 *
 * Usage:  a block's row: its column's id (an enum's value: its place + 1, values having no id),
 *         its top from the block's top, and its parts.
 */
export interface BlockRow {
  id: number;
  top: number;
  parts: ColumnParts;
}

/**
 * FooterLine
 *
 * Usage:  a line of a table's unfolded footer (docs/specs/database-indexes.md, item 12), every
 *         place from the row's left edge: an index or a check (its id), its glyph, its name as
 *         shown (grey when automatic), its pills (UQ, a method), then its parts or its expression
 *         as shown, each cut with "…" to the row's width.
 */
export interface FooterLine {
  kind: 'index' | 'check';
  id: number;
  icon: string;
  name: string;
  auto: boolean;
  nameX: number;
  nameWidth: number;
  pills: Pill[];
  text: string;
  textX: number;
  textWidth: number;
}

/**
 * BlockFooter
 *
 * Usage:  a table's footer: its top (its line across the card) from the block's top, its folded
 *         line (glyph, summary `2 indexes · 1 check` as shown, its start and width), and its
 *         unfolded lines, which the overlay draws under the card while it is hovered or selected.
 */
export interface BlockFooter {
  top: number;
  icon: string;
  summary: string;
  summaryX: number;
  summaryWidth: number;
  lines: FooterLine[];
}

/**
 * footerRowTop
 *
 * Args:    footer: a table's; line: a line's place (0 for the folded one)
 * Returns: the top of that line's row (FOOTER_ROW high) from the block's top
 */
export function footerRowTop(footer: BlockFooter, line: number): number {
  return footer.top + FOOTER_LINE + FOOTER_PADDING_Y + line * FOOTER_ROW;
}

/**
 * BlockLayout
 *
 * Usage:  a table or an enum laid out from its definition in its brick's width: whether it is an
 *         enum, its icon (the definition's, or the table's or the list by default), its header,
 *         its rows' left edge, width and height, its rows in order, and the first of its last
 *         rows that are timestamps (rows.length for none).
 */
export interface BlockLayout {
  enumeration: boolean;
  /** A view's kind, for its outline; absent for a table or an enum. */
  view?: 'view' | 'materialized';
  icon: string;
  header: HeaderParts;
  rowX: number;
  rowWidth: number;
  rowHeight: number;
  rows: BlockRow[];
  stamps: number;
  /** A table's footer, when it has indexes or checks (docs/specs/database-indexes.md). */
  footer?: BlockFooter;
  /** A routine's language, a pill against the header's right (x from the block's left). */
  pill?: Pill;
  /** A table's band of badges, when it has triggers, a partitioning or row security
   * (docs/specs/database-routines.md, item 14): under its rows, above its footer. */
  band?: FooterParts;
  /** The count of rows its level hides, `+n`, as a pill at the header's right (its label, its
   * left edge and width from the block's left edge); undefined when none is hidden
   * (docs/specs/database-detail-levels.md, item 2). */
  hidden?: HiddenPill | undefined;
}

/** The `+n` pill of a block's header: its label, its left edge and its width. */
export interface HiddenPill {
  label: string;
  x: number;
  width: number;
}

// The `+n` pill of a block hiding n rows, at the header's right, in the flags' font
function hiddenPill(
  count: number,
  width: number,
  measure: BlockTextMeasure,
): HiddenPill | undefined {
  if (count <= 0) {
    return undefined;
  }

  const label = `+${String(count)}`;
  const pillWidth = measure(label, 'flag') + FLAG_PADDING * 2;
  return { label, x: width - BLOCK_BORDER - HEADER_PADDING_RIGHT - pillWidth, width: pillWidth };
}

// The SQL types, lower case: a type not among them names an enum
const KNOWN_TYPES: ReadonlySet<string> = new Set(SQL_TYPES);

// An icon's name as the icon library writes them (docs/specs/icon-library.md)
const ICON_NAME = /^[a-z0-9-]{1,64}$/;

/**
 * isTimestamp
 *
 * Args:    name: a column's name
 * Returns: whether it is one of the bookkeeping columns kept apart (created_at, updated_at,
 *          deleted_at)
 */
export function isTimestamp(name: string): boolean {
  return TIMESTAMPS.has(name.toLowerCase());
}

/**
 * isEnumType
 *
 * Args:    type: a column's type as written
 * Returns: whether it names an enum: not an SQL type, its size and an array's brackets
 *          aside. The texts are laid out per brick, without the page, so the page's enums are
 *          known by this rather than by name: a type that is neither is a problem of its own.
 */
export function isEnumType(type: string): boolean {
  return type !== '' && !KNOWN_TYPES.has(baseName(type));
}

/**
 * columnParts
 *
 * Args:    column: a column's definition; width: its row's; measure: the blocks' texts' widths
 * Returns: where each part of the row lies: the badge in its column (kept empty so the names
 *          align), the name after it, the type against the right, the flags' pills before the
 *          type; the type keeps half the room at most, the name what is left, each cut with "…"
 */
export function columnParts(
  column: ColumnDef,
  width: number,
  measure: BlockTextMeasure,
  indexed = false,
): ColumnParts {
  const nameX = ROW_PADDING + BADGE_COLUMN + CELL_GAP;
  const right = width - ROW_PADDING;
  const room = Math.max(right - nameX, 0);
  const shownType = cut(column.type, room / 2, measure, 'type');
  const typeWidth = shownType === '' ? 0 : measure(shownType, 'type');
  const typeX = right - typeWidth;
  const pills: Pill[] = [];
  const flags = flagsOf(column, indexed);
  // The pills, laid from the type leftward, in their order once placed
  let pillRight = typeX - (typeWidth > 0 ? CELL_GAP : 0);

  for (let k = flags.length - 1; k >= 0; k -= 1) {
    const label = flags[k] ?? '';
    const pillWidth = measure(label, 'flag') + FLAG_PADDING * 2;
    pills.unshift({ label, x: pillRight - pillWidth, width: pillWidth });
    pillRight -= pillWidth + FLAG_GAP;
  }

  const nameEnd = pills.length > 0 ? pillRight + FLAG_GAP - CELL_GAP : typeX - CELL_GAP;
  const shownName = cut(column.name, Math.max(nameEnd - nameX, 0), measure, 'name');

  return {
    badge: column.pk ? BADGE_KEY : column.unique ? BADGE_UNIQUE : BADGE_NONE,
    name: shownName,
    nameX,
    nameWidth: shownName === '' ? 0 : measure(shownName, 'name'),
    type: shownType,
    typeX,
    typeWidth,
    pills,
    enumType: isEnumType(column.type),
    timestamp: isTimestamp(column.name),
  };
}

/**
 * valueParts
 *
 * Args:    name: an enum's value; width: its row's; measure: the blocks' texts' widths
 * Returns: its row's parts: its name alone, ROW_PADDING in, cut with "…"; no badge, flag or type
 */
export function valueParts(name: string, width: number, measure: BlockTextMeasure): ColumnParts {
  const shown = cut(name, Math.max(width - 2 * ROW_PADDING, 0), measure, 'name');

  return {
    badge: BADGE_NONE,
    name: shown,
    nameX: ROW_PADDING,
    nameWidth: shown === '' ? 0 : measure(shown, 'name'),
    type: '',
    typeX: width - ROW_PADDING,
    typeWidth: 0,
    pills: [],
    enumType: false,
    timestamp: false,
  };
}

/**
 * labelParts
 *
 * Args:    row: a sequence's or a routine's row; width: its row's; measure: the texts' widths
 * Returns: its parts: its label as the name, ROW_PADDING in (no badge column), its value as the
 *          type against the right (half the room at most), its pill before the value, each cut
 *          with "…"
 */
export function labelParts(row: LabelRow, width: number, measure: BlockTextMeasure): ColumnParts {
  const nameX = ROW_PADDING;
  const right = width - ROW_PADDING;
  const room = Math.max(right - nameX, 0);
  const type = cut(row.value, room / 2, measure, 'type');
  const typeWidth = type === '' ? 0 : measure(type, 'type');
  const typeX = right - typeWidth;
  const pills: Pill[] = [];
  let nameEnd = typeX - (typeWidth > 0 ? CELL_GAP : 0);

  if (row.pill !== '') {
    const pillWidth = measure(row.pill, 'flag') + FLAG_PADDING * 2;
    pills.push({ label: row.pill, x: nameEnd - pillWidth, width: pillWidth });
    nameEnd -= pillWidth + CELL_GAP;
  }

  const name = cut(row.label, Math.max(nameEnd - nameX, 0), measure, 'name');

  return {
    badge: BADGE_NONE,
    name,
    nameX,
    nameWidth: name === '' ? 0 : measure(name, 'name'),
    type,
    typeX,
    typeWidth,
    pills,
    enumType: false,
    timestamp: false,
    muted: row.muted,
  };
}

/**
 * footerParts
 *
 * Args:    badges: a table's footer's; top: its band's top from the block's top; measure: the
 *          texts' widths
 * Returns: the footer laid out: its badges in a line, FOOTER_PADDING in from the border
 */
export function footerParts(
  badges: readonly FooterBadge[],
  top: number,
  measure: BlockTextMeasure,
): FooterParts {
  let x = BLOCK_BORDER + FOOTER_PADDING;
  const laid = badges.map((badge): FooterBadgeParts => {
    const width = footerBadgeWidth(badge, measure);
    const part = { ...badge, x, width };
    x += width + FOOTER_GAP;
    return part;
  });

  return { top, badges: laid };
}

/**
 * headerParts
 *
 * Args:    name: a table's or an enum's name; width: its block's; measure: the texts' widths
 * Returns: where its icon lies (its left edge) and its name as shown, from the block's left edge:
 *          the icon HEADER_PADDING_LEFT in from the border, the name a gap after it, cut with "…"
 *          HEADER_PADDING_RIGHT from the right border
 */
export function headerParts(
  name: string,
  width: number,
  measure: BlockTextMeasure,
  schema?: string,
): HeaderParts {
  const iconX = BLOCK_BORDER + HEADER_PADDING_LEFT;
  const startX = iconX + HEADER_ICON + CELL_GAP;
  const room = Math.max(width - BLOCK_BORDER - HEADER_PADDING_RIGHT - startX, 0);
  const whole = schema === undefined ? name : `${schema}.${name}`;
  const shown = cut(whole, room, measure, 'header');
  // The schema's prefix, when it is shown whole; the name after it
  const prefix = schema !== undefined && shown.startsWith(`${schema}.`) ? `${schema}.` : '';
  const rest = shown.slice(prefix.length);
  const prefixWidth = prefix === '' ? 0 : measure(prefix, 'header');

  return {
    iconX,
    nameX: startX + prefixWidth,
    name: rest,
    nameWidth: rest === '' ? 0 : measure(rest, 'header'),
    prefix,
    prefixX: startX,
  };
}

/**
 * headerTop
 *
 * Returns: the top of the header's band from the block's top (under the border); the band is
 *          BLOCK_HEADER high
 */
export function headerTop(): number {
  return BLOCK_BORDER;
}

// The layouts kept, by width and text; cleared whole past KEPT_LAYOUTS (a page holds far fewer
// blocks), and when the measure changes (the font arrived)
const KEPT_LAYOUTS = 4096;
const layouts = new Map<string, BlockLayout | null>();
let layoutsMeasure: BlockTextMeasure | undefined;

/**
 * blockLayout
 *
 * Args:    role: the brick's (BLOCK_TABLE or BLOCK_ENUM); text: its definition; width: its
 *          brick's; measure: the blocks' texts' widths
 * Returns: the block laid out, or undefined when the text is not a definition. Kept by role,
 *          width and text, so a brick's definition is parsed and laid out once a version, by the
 *          blocks and the texts alike.
 */
export function blockLayout(
  role: number,
  text: string,
  width: number,
  measure: BlockTextMeasure,
): BlockLayout | undefined {
  if (measure !== layoutsMeasure) {
    layouts.clear();
    layoutsMeasure = measure;
  }

  const key = `${String(role)}|${String(width)}|${text}`;
  const kept = layouts.get(key);

  if (kept !== undefined) {
    return kept ?? undefined;
  }

  if (layouts.size >= KEPT_LAYOUTS) {
    layouts.clear();
  }

  const made = makeLayout(role, text, width, measure);
  layouts.set(key, made ?? null);

  return made;
}

// A block laid out from its definition: a table's columns or an enum's values as rows
function makeLayout(
  role: number,
  text: string,
  width: number,
  measure: BlockTextMeasure,
): BlockLayout | undefined {
  const rowX = BLOCK_BORDER + BODY_PADDING_X;
  const rowWidth = Math.max(width - 2 * rowX, 0);

  if (role === BLOCK_SEQUENCE || role === BLOCK_ROUTINE) {
    return labelLayout(role, text, width, measure);
  }

  if (role === BLOCK_ENUM) {
    const enumeration = readEnum(text);

    if (!enumeration) {
      return undefined;
    }

    const shown = detailOf(enumeration) === 'full' ? enumeration.values : [];
    const rows = shown.map((value, index) => ({
      id: index + 1,
      top: rowTop(index, VALUE_HEIGHT),
      parts: valueParts(value.name, rowWidth, measure),
    }));

    return {
      enumeration: true,
      icon: ENUM_ICON,
      header: headerParts(
        enumeration.name,
        headerRoom(enumeration, width),
        measure,
        enumeration.schema,
      ),
      rowX,
      rowWidth,
      rowHeight: VALUE_HEIGHT,
      rows,
      stamps: rows.length,
      hidden: hiddenPill(hiddenCount(enumeration), width, measure),
    };
  }

  if (role === BLOCK_VIEW) {
    const view = readView(text);

    if (!view) {
      return undefined;
    }

    // A view's rows: a name and a type, the link glyph on a column taken from a read
    const rows = view.columns.map((column, index) => ({
      id: column.id,
      top: rowTop(index, ROW_HEIGHT),
      parts: {
        ...columnParts(blankColumn(column.id, column.name, column.type), rowWidth, measure),
        badge: column.source === null ? BADGE_NONE : BADGE_LINK,
        timestamp: false,
      },
    }));

    return {
      enumeration: false,
      view: view.materialized ? 'materialized' : 'view',
      icon: view.materialized ? MATERIALIZED_ICON : VIEW_ICON,
      header: headerParts(view.name, width, measure, view.schema),
      rowX,
      rowWidth,
      rowHeight: ROW_HEIGHT,
      rows,
      stamps: rows.length,
    };
  }

  const table = role === BLOCK_TABLE ? readTable(text) : undefined;

  if (!table) {
    return undefined;
  }

  const rows = shownColumns(table).map((column, index) => ({
    id: column.id,
    top: rowTop(index, ROW_HEIGHT),
    parts: columnParts(column, rowWidth, measure, isIndexed(table, column.id)),
  }));
  const footer = footerOf(table, rowWidth, measure);
  // The timestamps kept apart: the last rows, when they all are
  let stamps = rows.length;

  while (stamps > 0 && rows[stamps - 1]?.parts.timestamp === true) {
    stamps -= 1;
  }

  // The band and the footer at full only (Keys and Name only show their rows alone)
  const badges = shownBadges(table);
  const band =
    badges.length > 0
      ? footerParts(
          badges,
          BLOCK_BORDER + BLOCK_HEADER + rowsHeight(rows.length, ROW_HEIGHT),
          measure,
        )
      : undefined;

  return {
    enumeration: false,
    icon: table.icon !== null && ICON_NAME.test(table.icon) ? table.icon : TABLE_ICON,
    header: headerParts(table.name, headerRoom(table, width), measure, table.schema),
    rowX,
    rowWidth,
    rowHeight: ROW_HEIGHT,
    rows,
    stamps,
    ...(footer ? { footer } : {}),
    ...(band ? { band } : {}),
    hidden: hiddenPill(hiddenCount(table), width, measure),
  };
}

/**
 * footerLineParts
 *
 * Args:    line: what the line shows (its kind, id, glyph, name and whether it is automatic, its
 *          pills' labels, its text); width: the row's; measure: the texts' widths
 * Returns: the line laid out: its name after the badge's column (two thirds of the room at most), its
 *          pills after it, its text after them, each cut with "…"
 */
export function footerLineParts(
  line: { kind: 'index' | 'check'; id: number; icon: string; name: string; auto: boolean },
  labels: readonly string[],
  text: string,
  width: number,
  measure: BlockTextMeasure,
): FooterLine {
  const nameX = ROW_PADDING + BADGE_COLUMN + CELL_GAP;
  const right = width - ROW_PADDING;
  const name = cut(line.name, Math.max(((right - nameX) * 2) / 3, 0), measure, 'name');
  const nameWidth = name === '' ? 0 : measure(name, 'name');
  const pills: Pill[] = [];
  let x = nameX + nameWidth + CELL_GAP;

  for (const label of labels) {
    const pillWidth = measure(label, 'flag') + FLAG_PADDING * 2;

    if (x + pillWidth > right) {
      break;
    }

    pills.push({ label, x, width: pillWidth });
    x += pillWidth + FLAG_GAP;
  }

  const textX = pills.length > 0 ? x - FLAG_GAP + CELL_GAP : x;
  const shown = cut(text, Math.max(right - textX, 0), measure, 'type');

  return {
    ...line,
    name,
    nameX,
    nameWidth,
    pills,
    text: shown,
    textX,
    textWidth: shown === '' ? 0 : measure(shown, 'type'),
  };
}

// A table's footer laid out in its rows' width, or undefined when it has no index nor check
function footerOf(
  table: TableDef,
  width: number,
  measure: BlockTextMeasure,
): BlockFooter | undefined {
  const summary = shownSummary(table);

  if (summary === '') {
    return undefined;
  }

  const summaryX = ROW_PADDING + BADGE_COLUMN + CELL_GAP;
  const shown = cut(summary, Math.max(width - ROW_PADDING - summaryX, 0), measure, 'type');
  const lines: FooterLine[] = [
    ...indexesOf(table).map((index) =>
      footerLineParts(
        {
          kind: 'index',
          id: index.id,
          icon: index.unique ? KEY_ICON : INDEX_ICON,
          name: indexName(table, index),
          auto: index.name === null,
        },
        [
          ...(index.unique ? ['UQ'] : []),
          ...(index.method !== null && index.method !== 'btree'
            ? [index.method.toUpperCase()]
            : []),
        ],
        indexParts(table, index),
        width,
        measure,
      ),
    ),
    ...checksOf(table).map((check) =>
      footerLineParts(
        {
          kind: 'check',
          id: check.id,
          icon: CHECK_ICON,
          name: checkName(table, check),
          auto: check.name === null,
        },
        [],
        check.expr,
        width,
        measure,
      ),
    ),
  ];

  return {
    top: footerTop(table),
    icon: indexesOf(table).length > 0 ? INDEX_ICON : CHECK_ICON,
    summary: shown,
    summaryX,
    summaryWidth: shown === '' ? 0 : measure(shown, 'type'),
    lines,
  };
}

// A sequence or a routine laid out: its rows a label and a value each, a routine's language a
// pill against its header's right, its name cut to leave it room
function labelLayout(
  role: number,
  text: string,
  width: number,
  measure: BlockTextMeasure,
): BlockLayout | undefined {
  const rowX = BLOCK_BORDER + BODY_PADDING_X;
  const rowWidth = Math.max(width - 2 * rowX, 0);
  const sequence = role === BLOCK_SEQUENCE ? readSequence(text) : undefined;
  const routine = role === BLOCK_ROUTINE ? readRoutine(text) : undefined;
  const def = sequence ?? routine;

  if (!def) {
    return undefined;
  }

  const labels = sequence ? sequenceRows(sequence) : routine ? routineRows(routine) : [];
  const rows = labels.map((label, index) => ({
    id: index + 1,
    top: rowTop(index, VALUE_HEIGHT),
    parts: labelParts(label, rowWidth, measure),
  }));
  const pillWidth = routine ? languagePillWidth(routine.language, measure) : 0;
  const room = pillWidth > 0 ? width - pillWidth - CELL_GAP : width;
  const pill =
    routine && pillWidth > 0
      ? {
          label: routine.language,
          x: width - BLOCK_BORDER - HEADER_PADDING_RIGHT - pillWidth,
          width: pillWidth,
        }
      : undefined;

  return {
    enumeration: true,
    icon: sequence ? SEQUENCE_ICON : routine?.kind === 'procedure' ? PROCEDURE_ICON : FUNCTION_ICON,
    header: headerParts(def.name, room, measure),
    rowX,
    rowWidth,
    rowHeight: VALUE_HEIGHT,
    rows,
    stamps: rows.length,
    ...(pill ? { pill } : {}),
  };
}

// The width the header's name may take: the block's, less the `+n` pill's room when its level is
// not full (database-layout.ts keeps that room in the block's width)
function headerRoom(definition: TableDef | EnumDef, width: number): number {
  return detailOf(definition) === 'full' ? width : width - HIDDEN_PILL_ROOM;
}

/**
 * tint
 *
 * Args:    color: 0xRRGGBB; share: how much of it, 0 to 1
 * Returns: the colour mixed with white, `share` of it: a tint as workbench lays it on the card
 */
export function tint(color: number, share: number): number {
  const mix = (shift: number): number => {
    const channel = (color >>> shift) & 0xff;
    return Math.round(255 + (channel - 255) * share) << shift;
  };

  return mix(16) | mix(8) | mix(0);
}

// A type's name alone, lower case: its size, an array's brackets and a `?` taken off
function baseName(type: string): string {
  return type.toLowerCase().replace(/\(.*$/, '').replace(/\[\]$/, '').replace(/\?$/, '').trim();
}

// A text cut with "…" to fit `room` board units in a block's font; '' when nothing fits
function cut(
  text: string,
  room: number,
  measure: BlockTextMeasure,
  font: 'header' | 'name' | 'type' | 'flag',
): string {
  if (text === '' || measure(text, font) <= room) {
    return text;
  }

  for (let end = text.length - 1; end > 0; end -= 1) {
    const shown = `${text.slice(0, end)}…`;

    if (measure(shown, font) <= room) {
      return shown;
    }
  }

  return '';
}
