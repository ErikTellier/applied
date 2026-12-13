// A Database page's blocks, their geometry (docs/specs/database-tables.md, items 1 to 4, 6 to 8
// and 11): where a column row's badge, name, flags and type lie, what a header holds, which rows
// are the timestamps kept apart, and the colours and sizes the blocks are drawn with, taken from
// workbench's database diagram (its dbml/canvas layout). Pure, and apart from PixiJS: the texts'
// layout (text-layout.ts) and the blocks' layer (board-blocks.ts) both read it, so a row's texts
// and the pills and badge under them always agree, and it is unit tested without a GPU.
import { parseColumn } from '../diagrams/columns.js';

/** The roles of a Database page's bricks (diagrams/database.ts), repeated here for the engine. */
export const BLOCK_TABLE = 1;
export const BLOCK_TABLE_NAME = 2;
export const BLOCK_COLUMN = 3;
export const BLOCK_GROUP = 5;
export const BLOCK_ENUM = 6;
export const BLOCK_ENUM_VALUE = 7;

/**
 * isBlockRole
 *
 * Args:    role: a brick's role on a diagram page
 * Returns: whether the brick is drawn as a block of its own rather than as its rectangle: a
 *          table, its header, a column, a group, an enum or an enum's value (a relation is an
 *          arrow, drawn by the arrows)
 */
export function isBlockRole(role: number): boolean {
  return role === 1 || role === 2 || role === 3 || role === 5 || role === 6 || role === 7;
}

/** A card's corners, its border's width, and a row's band's corners, in board units. */
export const CARD_RADIUS = 12;
export const CARD_BORDER = 1;
export const ROW_RADIUS = 6;

/**
 * A table's padding around its header and rows, and its header band's height, from the frame's
 * top (docs/specs/database-tables.md, items 2 and 3): the header brick lies TABLE_INSET in and is
 * taller than the band, its last part being the body's top padding. A table made before has no
 * padding, its header brick being its band.
 */
export const TABLE_INSET = 8;
export const HEADER_BAND = 44;

/** A row's drawn height inside its brick (2 taller, so rows are drawn 2 apart). */
export const ROW_DRAWN = 34;

/**
 * headerInset
 *
 * Args:    headerHeight: a header brick's height
 * Returns: how far its band's frame lies outside it, left and up: TABLE_INSET for a padded table
 *          (its header taller than the band), 0 for a table made before
 */
export function headerInset(headerHeight: number): number {
  return headerHeight > HEADER_BAND ? TABLE_INSET : 0;
}

/** A group's corners, and its tab's padding beside its name. */
export const GROUP_RADIUS = 16;
export const TAB_PADDING = 8;

/** Inside a row: its padding, the badge's size and column, the gap between its parts. */
export const ROW_PADDING = 10;
export const BADGE_SIZE = 18;
export const BADGE_RADIUS = 5;
export const BADGE_COLUMN = 22;
export const CELL_GAP = 10;

/** A badge's glyph, drawn in its middle, in board units. */
export const BADGE_ICON = 11;

/** The flags' pills: their height, the padding beside their text, the gap between two. */
export const PILL_HEIGHT = 17;
export const PILL_PADDING = 5;
export const PILL_GAP = 4;
export const PILL_RADIUS = 4;

/** A header's icon: its size and its place from the header's left edge. */
export const HEADER_ICON = 16;
export const HEADER_PADDING = 16;

/** The texts' sizes: a header's name, a column's name and type, a flag, the U of a badge. */
export const HEADER_FONT = 14;
export const NAME_FONT = 13;
export const TYPE_FONT = 12.5;
export const FLAG_FONT = 10.5;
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
 * type and of the flags, a foreign key's badge, a unique column's badge, the hover band, a bar.
 */
export const CARD_FILL = 0xffffff;
export const CARD_LINE = 0xe4e4e7;
export const NAME_INK = 0x18181b;
export const MUTED = 0x71717a;
export const FOREIGN_BADGE = 0x52525b;
export const UNIQUE_BADGE = 0xa1a1aa;
export const HOVER_BAND = 0xf4f4f5;
export const BAR_GREY = 0xd4d4d8;

/**
 * The texts' tones past the bricks' eight colours (an index of BRICK_TEXT_COLORS below 8): white,
 * a name's ink and the grey of a type. The glyph shader and the HTML texts hold them after the
 * eight (palette-glsl.ts, html-texts.ts).
 */
export const TONE_WHITE = 8;
export const TONE_INK = 9;
export const TONE_MUTED = 10;
export const BLOCK_TONES = [0xffffff, NAME_INK, MUTED] as const;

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

/** A badge's kind: none, a primary key, a foreign key, a unique column. */
export const BADGE_NONE = 0;
export const BADGE_KEY = 1;
export const BADGE_LINK = 2;
export const BADGE_UNIQUE = 3;

/**
 * Measure
 *
 * Usage:  a string's width at a font size of 1, in a face (0 regular, 1 bold), as the font gives.
 */
export type BlockMeasure = (text: string, face?: number) => number;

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
 * Usage:  a column row laid out, every place from the row's left edge in board units: the badge
 *         its line asks for (a foreign key is set by the relations, not by the line), the name
 *         and the type as shown (cut with "…" when the row is narrow) with their places and
 *         widths, the flags' pills, whether the type names an enum (not a type of any dialect)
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
}

// The types of every dialect, lower case: a type not among them names an enum
const KNOWN_TYPES = new Set([
  'int',
  'integer',
  'bigint',
  'smallint',
  'tinyint',
  'mediumint',
  'decimal',
  'numeric',
  'float',
  'double',
  'real',
  'money',
  'bool',
  'boolean',
  'bit',
  'char',
  'varchar',
  'text',
  'tinytext',
  'mediumtext',
  'longtext',
  'date',
  'time',
  'timetz',
  'timestamp',
  'timestamptz',
  'datetime',
  'interval',
  'year',
  'uuid',
  'json',
  'jsonb',
  'blob',
  'longblob',
  'binary',
  'varbinary',
  'bytea',
  'serial',
  'bigserial',
  'inet',
  'cidr',
  'xml',
  'enum',
  'string',
]);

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
 * flagsOf
 *
 * Args:    line: a column's line
 * Returns: the flags its pills say, in their order: AI (auto increment), NN (not null, for a
 *          column that is not a key), CK (a check), as workbench draws them
 */
export function flagsOf(line: string): string[] {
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
 * columnParts
 *
 * Args:    line: a column's line; width: its row's; measure: the font's widths; value: an enum's
 *          value, its name alone and no badge
 * Returns: where each part of the row lies: the badge in its column (kept empty so the names
 *          align), the name after it, the type against the right, the flags' pills before the
 *          type; the type keeps half the room at most, the name what is left, each cut with "…"
 */
export function columnParts(
  line: string,
  width: number,
  measure: BlockMeasure,
  value = false,
): ColumnParts {
  const column = parseColumn(line);
  const nameX = value ? ROW_PADDING : ROW_PADDING + BADGE_COLUMN + CELL_GAP;
  const right = width - ROW_PADDING;
  const type = value ? '' : column.type;
  const room = Math.max(right - nameX, 0);
  const shownType = cut(type, room / 2, TYPE_FONT, measure, 0);
  const typeWidth = measure(shownType) * TYPE_FONT;
  const typeX = right - typeWidth;
  const pills: Pill[] = [];
  // The pills, laid from the type leftward, in their order once placed
  let pillRight = typeX - (typeWidth > 0 ? CELL_GAP : 0);

  if (!value) {
    const flags = flagsOf(line);

    for (let k = flags.length - 1; k >= 0; k -= 1) {
      const label = flags[k] ?? '';
      const pillWidth = measure(label, 1) * FLAG_FONT + PILL_PADDING * 2;
      pills.unshift({ label, x: pillRight - pillWidth, width: pillWidth });
      pillRight -= pillWidth + PILL_GAP;
    }
  }

  const nameEnd = pills.length > 0 ? pillRight + PILL_GAP - CELL_GAP : typeX - CELL_GAP;
  const shownName = cut(column.name, Math.max(nameEnd - nameX, 0), NAME_FONT, measure, 0);
  const badge = value
    ? BADGE_NONE
    : column.pk
      ? BADGE_KEY
      : column.unique
        ? BADGE_UNIQUE
        : BADGE_NONE;

  return {
    badge,
    name: shownName,
    nameX,
    nameWidth: measure(shownName) * NAME_FONT,
    type: shownType,
    typeX,
    typeWidth,
    pills,
    enumType: type !== '' && !KNOWN_TYPES.has(baseName(type)),
    timestamp: !value && isTimestamp(column.name),
  };
}

/**
 * columnNaturalWidth
 *
 * Args:    line: a column's line; measure: the font's widths; value: an enum's value
 * Returns: the width its row needs to show every part whole: its padding, the badge's column,
 *          the name, the pills and the type, with their gaps (Fit, docs/specs/database-tables.md)
 */
export function columnNaturalWidth(line: string, measure: BlockMeasure, value = false): number {
  const column = parseColumn(line);
  const name = measure(column.name) * NAME_FONT;

  if (value) {
    return ROW_PADDING * 2 + name;
  }

  const type = measure(column.type) * TYPE_FONT;
  const flags = flagsOf(line);
  const pills = flags.reduce(
    (total, flag, k) =>
      total + measure(flag, 1) * FLAG_FONT + PILL_PADDING * 2 + (k > 0 ? PILL_GAP : 0),
    0,
  );

  return (
    ROW_PADDING * 2 +
    BADGE_COLUMN +
    CELL_GAP +
    name +
    (pills > 0 ? CELL_GAP + pills : 0) +
    (type > 0 ? CELL_GAP + type : 0)
  );
}

/**
 * headerParts
 *
 * Args:    name: a table's or an enum's name; width: its header's; measure: the font's widths
 * Returns: where its icon lies (its left edge) and its name as shown, from the header's left
 *          edge: the icon HEADER_PADDING in, the name a gap after it, cut with "…"
 */
export function headerParts(
  name: string,
  width: number,
  measure: BlockMeasure,
): { iconX: number; nameX: number; name: string; nameWidth: number } {
  const nameX = HEADER_PADDING + HEADER_ICON + CELL_GAP;
  const shown = cut(name, Math.max(width - nameX - HEADER_PADDING, 0), HEADER_FONT, measure, 1);

  return { iconX: HEADER_PADDING, nameX, name: shown, nameWidth: measure(shown, 1) * HEADER_FONT };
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

// A text cut with "…" to fit `room` board units at `size` in `face`; '' when nothing fits
function cut(
  text: string,
  room: number,
  size: number,
  measure: BlockMeasure,
  face: number,
): string {
  if (measure(text, face) * size <= room) {
    return text;
  }

  for (let end = text.length - 1; end > 0; end -= 1) {
    const shown = `${text.slice(0, end)}…`;

    if (measure(shown, face) * size <= room) {
      return shown;
    }
  }

  return '';
}
