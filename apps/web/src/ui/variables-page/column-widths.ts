// The widths of a variables page's columns (docs/specs/formulas-for-people.md, item 42): the name's and the
// value's are those of what they hold, the note takes what is left, and goes under its line when that is
// too little. One set by hand is kept in this browser, by page, as a comfort. Apart from React, so that it
// is tested alone.
import { formulaOf } from '../../board/line-cells.js';
import { hexOf } from '@applied/contracts/brick';
import type { Variable } from '../../api/variables.js';
import { resultWords } from '../../api/lines.js';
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

// A pen a weight, each keeping its font: one changed at each text took longer than the measure itself
type Pen = CanvasRenderingContext2D | null;
let pens: { plain: Pen; bold: Pen } | undefined;

function penOf(font: string): Pen {
  const pen =
    typeof CanvasRenderingContext2D === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d');

  if (pen) {
    pen.font = font;
  }

  return pen;
}

// A text's width as the page writes it
function wide(text: string, bold: boolean): number {
  pens ??= {
    plain: penOf('13px Inter, system-ui, sans-serif'),
    bold: penOf('600 13px Inter, system-ui, sans-serif'),
  };
  const pen = bold ? pens.bold : pens.plain;

  return pen ? pen.measureText(text).width : text.length * LETTER;
}

// Each character's width alone, by weight: what is added up to tell which texts are worth a measure
const letters = { plain: new Map<string, number>(), bold: new Map<string, number>() };
// A text whose width tells the font's: the page's own comes after the first lines, which another wrote
const WITNESS = 'Width of 0.125 mm';
let witnessed = 0;
// What a text may take past its characters added up: the pairs a font sets further apart
const SPREAD = 1.05;

// A text's width added up from its characters', a little more than it takes: a page has a thousand lines
// to measure again when a value that all of them follow changes, and the few widest alone matter
function atMost(text: string, bold: boolean): number {
  const known = bold ? letters.bold : letters.plain;
  let width = 0;

  for (const letter of text) {
    let own = known.get(letter);

    if (own === undefined) {
      own = wide(letter, bold);
      known.set(letter, own);
    }

    width += own;
  }

  return width * SPREAD;
}

// The characters' widths forgotten once the font they were measured in is another
function sameFont(): void {
  const now = wide(WITNESS, false) + wide(WITNESS, true);

  if (now !== witnessed) {
    witnessed = now;
    letters.plain.clear();
    letters.bold.clear();
  }
}

// What a line's value takes on one line: a box and its unit, the swatches and codes of a colour, a formula
// and its result
function valueWidth(line: Variable, width: typeof wide): number {
  if (line.kind === 'colour') {
    const codes = [line.rgba, line.dark].flatMap((code) =>
      code === undefined ? [] : [hexOf(code)],
    );
    return 52 + codes.reduce((sum, code) => sum + 6 + width(code, false), 0);
  }

  if (line.formula !== undefined) {
    return (
      width(`= ${formulaOf(line)}`, false) +
      14 +
      width(resultWords(line.result, line.form) ?? '', true)
    );
  }

  const [number = '', ...unit] = inputOf(line).split(' ');
  return Math.max(72, width(number, false) + 18) + 8 + width(unit.join(' '), false);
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
  sameFont();

  for (const line of lines.slice(0, READ_MOST)) {
    const named = nameOf(line);

    // Measured when it may be the widest so far alone
    if (atMost(named, true) + NAME_PAD > name) {
      name = Math.max(name, wide(named, true) + NAME_PAD);
    }

    if (valueWidth(line, atMost) + VALUE_PAD > value) {
      value = Math.max(value, valueWidth(line, wide) + VALUE_PAD);
    }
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
