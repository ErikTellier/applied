// The widths of a variables page's columns (docs/specs/formulas-for-people.md, item 42): the name's and the
// value's are those of what they hold, the note takes what is left, and goes under its line when that is
// too little. One set by hand is kept in this browser, by page, as a comfort. Apart from React, so that it
// is tested alone.
import { formulaOf } from '../../board/line-cells.js';
import { hexOf } from '@applied/contracts/brick';
import type { Variable } from '../../api/variables.js';
import { inputOf, nameOf } from '../../board/lines.js';

/** The widths of the two columns that have one, in pixels, those set by hand alone. */
export interface HandWidths {
  name?: number;
  value?: number;
}

/** The columns as they are laid out: `under` puts the notes under their lines. */
export interface Columns {
  name: number;
  value: number;
  under: boolean;
}

// What stands around a name (the grip's room among it) and a value in their cells
const NAME_PAD = 36;
const VALUE_PAD = 26;
const NAME_LEAST = 120;
const VALUE_LEAST = 260;
const LEAST = 72;
// The least a note is read in beside its line
const NOTE_LEAST = 150;
// Every line counts for a page of a usual length; past it, the first ones speak for the others
const READ_MOST = 2000;
// A letter's width where nothing measures (a test's document)
const LETTER = 7.2;

let pen: CanvasRenderingContext2D | null | undefined;

// A text's width as the page writes it
function wide(text: string, bold: boolean): number {
  pen ??=
    typeof CanvasRenderingContext2D === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d');

  if (!pen) {
    return text.length * LETTER;
  }

  pen.font = `${bold ? '600 ' : ''}13px Inter, system-ui, sans-serif`;
  return pen.measureText(text).width;
}

// What a line's value takes on one line: a box and its unit, the swatches and codes of a colour, a formula
// and its result
function valueWidth(line: Variable): number {
  if (line.kind === 'colour') {
    const codes = [line.rgba, line.dark].flatMap((code) =>
      code === undefined ? [] : [hexOf(code)],
    );
    return 52 + codes.reduce((sum, code) => sum + 6 + wide(code, false), 0);
  }

  if (line.formula !== undefined) {
    return wide(`= ${formulaOf(line)}`, false) + 14 + wide(line.result?.text ?? '', true);
  }

  const [number = '', ...unit] = inputOf(line).split(' ');
  return Math.max(72, wide(number, false) + 18) + 8 + wide(unit.join(' '), false);
}

/**
 * fittedWidths
 *
 * Args:    lines: the page's
 * Returns: the widths its names and its values take, each on one line
 */
export function fittedWidths(lines: readonly Variable[]): Required<HandWidths> {
  let name = NAME_LEAST;
  let value = VALUE_LEAST;

  for (const line of lines.slice(0, READ_MOST)) {
    name = Math.max(name, wide(nameOf(line), true) + NAME_PAD);
    value = Math.max(value, valueWidth(line) + VALUE_PAD);
  }

  return { name: Math.ceil(name), value: Math.ceil(value) };
}

/**
 * columnsIn
 *
 * Args:    width: the table's; fitted: what its lines take (fittedWidths); hand: the widths set by hand
 * Returns: the columns: a formula too long for its part wraps, and a note with too little room goes under
 */
export function columnsIn(
  width: number,
  fitted: Required<HandWidths>,
  hand: HandWidths = {},
): Columns {
  const held = (wanted: number, most: number): number =>
    Math.round(Math.max(LEAST, Math.min(wanted, Math.max(LEAST, most))));
  const name = held(hand.name ?? Math.min(fitted.name, width * 0.4), width - VALUE_LEAST);
  const value = held(hand.value ?? Math.min(fitted.value, width * 0.5), width - name);

  return { name, value, under: width - name - value < NOTE_LEAST };
}

const widthsKey = (page: number): string => `applied.columns.${String(page)}`;

/**
 * keptWidths, keepWidths
 *
 * Args:    page: a page's id; hand: the widths set by hand
 * Returns: those kept for it; nothing, them kept. Storage that fails only forgets the comfort
 */
export function keptWidths(page: number): HandWidths {
  try {
    const kept = JSON.parse(localStorage.getItem(widthsKey(page)) ?? '{}') as Record<
      string,
      unknown
    > | null;
    const of = (key: string): number | undefined => {
      const width = kept?.[key];
      return typeof width === 'number' && width > 0 ? width : undefined;
    };
    const [name, value] = [of('name'), of('value')];
    return {
      ...(name === undefined ? {} : { name }),
      ...(value === undefined ? {} : { value }),
    };
  } catch {
    return {};
  }
}

export function keepWidths(page: number, hand: HandWidths): void {
  try {
    if (Object.keys(hand).length > 0) {
      localStorage.setItem(widthsKey(page), JSON.stringify(hand));
    } else {
      localStorage.removeItem(widthsKey(page));
    }
  } catch {
    // Not kept: the columns have the width of what they hold the next time
  }
}
