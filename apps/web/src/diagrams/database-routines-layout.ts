// The size and rows of a sequence's and a routine's blocks, from their definitions
// (docs/specs/database-routines.md, items 2 and 6): a sequence is a small block as an enum is, a
// row per property set (a label and its value); a routine a block as a table is, a row per
// argument (its mode as a pill, its name, its type) and a last row for a function's return type,
// its language a pill in its header. The engine sets the bricks' width and height from these with
// each edit; the server computes the same (crates/applied-server/src/diagram_rules/routines.rs),
// checked by the shared fixture packages/contracts/fixtures/database-sizes.json.
import {
  BLOCK_BORDER,
  BLOCK_HEADER,
  BODY_PADDING_X,
  blockWidth,
  CELL_GAP,
  FLAG_PADDING,
  headerWidth,
  ROW_PADDING,
  rowsHeight,
  VALUE_HEIGHT,
  type BlockTextMeasure,
} from './database-layout.js';
import type { ArgMode, RoutineDef, SequenceDef } from './database-routines.js';

/**
 * LabelRow
 *
 * Usage:  a row of a sequence's or a routine's block: its label (a property's or an argument's
 * name), its value (a property's or a type), its pill (an argument's mode, '' for none) and
 * whether its label is muted (a default value, the return row).
 */
export interface LabelRow {
  label: string;
  value: string;
  pill: string;
  muted: boolean;
}

// An argument's mode as its pill shows it; none for `in`
const MODE_PILLS: Readonly<Record<ArgMode, string>> = {
  in: '',
  out: 'OUT',
  inout: 'INOUT',
  variadic: 'VAR',
};

/**
 * sequenceRows
 *
 * Args:    sequence: a definition
 * Returns: its block's rows: start and increment always (their default, 1, muted), then min,
 *          max, cache, cycle and the type only when set, and its owner
 */
export function sequenceRows(sequence: SequenceDef): LabelRow[] {
  const row = (label: string, value: string, muted = false): LabelRow => ({
    label,
    value,
    pill: '',
    muted,
  });
  const rows = [
    row('start', sequence.start ?? '1', sequence.start === null),
    row('increment', sequence.increment ?? '1', sequence.increment === null),
  ];

  for (const [label, value] of [
    ['min', sequence.min],
    ['max', sequence.max],
    ['cache', sequence.cache],
    ['type', sequence.type],
  ] as const) {
    if (value !== null) {
      rows.push(row(label, value));
    }
  }

  if (sequence.cycle) {
    rows.push(row('cycle', 'yes'));
  }

  if (sequence.owner !== null) {
    rows.push(row('owned by', `${sequence.owner.table}.${sequence.owner.column}`));
  }

  return rows;
}

/**
 * routineRows
 *
 * Args:    routine: a definition
 * Returns: its block's rows: an argument each, then for a function its return type
 */
export function routineRows(routine: RoutineDef): LabelRow[] {
  const rows = routine.args.map((arg): LabelRow => ({
    label: arg.name,
    value: arg.type,
    pill: MODE_PILLS[arg.mode],
    muted: false,
  }));

  if (routine.kind === 'function' && routine.returns !== null) {
    rows.push({ label: 'returns', value: routine.returns, pill: '', muted: true });
  }

  return rows;
}

/**
 * labelRowWidth
 *
 * Args:    row: a row; measure: the font's widths
 * Returns: the width it needs whole: its padding, its label, its pill and its value, with the
 *          gaps between them
 */
export function labelRowWidth(row: LabelRow, measure: BlockTextMeasure): number {
  return (
    ROW_PADDING * 2 +
    measure(row.label, 'name') +
    CELL_GAP +
    (row.pill === '' ? 0 : measure(row.pill, 'flag') + FLAG_PADDING * 2 + CELL_GAP) +
    measure(row.value, 'type')
  );
}

/**
 * languagePillWidth
 *
 * Args:    language: a routine's; measure: the font's widths
 * Returns: the width of its header's pill (0 for no language)
 */
export function languagePillWidth(language: string, measure: BlockTextMeasure): number {
  return language === '' ? 0 : measure(language, 'flag') + FLAG_PADDING * 2;
}

// The block's content width and its size, from its rows and its header's extra width
function sized(
  name: string,
  rows: readonly LabelRow[],
  extra: number,
  measure: BlockTextMeasure,
): { width: number; height: number; contentWidth: number } {
  const widest = rows.reduce((most, row) => Math.max(most, labelRowWidth(row, measure)), 0);
  const contentWidth = Math.max(
    widest + (BODY_PADDING_X + BLOCK_BORDER) * 2,
    headerWidth(name, measure) + extra + BLOCK_BORDER * 2,
  );

  return {
    width: blockWidth(contentWidth),
    height: BLOCK_BORDER * 2 + BLOCK_HEADER + rowsHeight(rows.length, VALUE_HEIGHT),
    contentWidth,
  };
}

/**
 * sequenceSize
 *
 * Args:    sequence: a definition; measure: the font's widths
 * Returns: its block's width, height and the width its content needs (before the least width)
 */
export function sequenceSize(
  sequence: SequenceDef,
  measure: BlockTextMeasure,
): { width: number; height: number; contentWidth: number } {
  return sized(sequence.name, sequenceRows(sequence), 0, measure);
}

/**
 * routineSize
 *
 * Args:    routine: a definition; measure: the font's widths
 * Returns: its block's width, height and content width: its header holds its language's pill
 *          after its name, a gap between them
 */
export function routineSize(
  routine: RoutineDef,
  measure: BlockTextMeasure,
): { width: number; height: number; contentWidth: number } {
  const pill = languagePillWidth(routine.language, measure);
  return sized(routine.name, routineRows(routine), pill > 0 ? pill + CELL_GAP : 0, measure);
}
