// A list kept on a variables page, apart from React so that it is tested alone
// (docs/specs/plots-and-algebra.md, item 24): a line whose formula is a list of numbers alone,
// "[12.1, 11.8, 12.6] s", is edited as a column, one value a row, and a column of numbers pasted from a
// spreadsheet fills it. Its row shows its first values, its count and a spark line of them.

import { comma, withLocal, withPoints } from '../../api/typed-numbers.js';

/** A list of numbers as its column edits it: its values as typed, and its unit, "" for none. */
export interface ListColumn {
  values: string[];
  unit: string;
}

// [values] unit, the values numbers alone between commas or semicolons
const LITERAL = /^\s*=?\s*\[([-+\d.eE,;\s]*)\]\s*(.*)$/u;
// A number in a cell of a spreadsheet: a point or a comma, its thousands maybe apart
const CELL_NUMBER = /^[-+\u2212]?(\d{1,3}([ \u00a0\u202f']\d{3})+|\d+)?([.,]\d+)?([eE][-+]?\d+)?$/u;

/**
 * literalList
 *
 * Args:    formula: a line's formula as its field shows it, with or without its "=", its numbers as this PC
 *          writes them ("[12,1; 11,8] s" where the comma is decimal); decimal: whether it is
 * Returns: its values, with points, and its unit when it is a list of numbers alone, else undefined
 */
export function literalList(formula: string | undefined, decimal = comma): ListColumn | undefined {
  const found = formula === undefined ? null : LITERAL.exec(withPoints(formula, decimal));

  if (!found) {
    return undefined;
  }

  const [, inside = '', unit = ''] = found;
  const values = inside
    .split(/[,;]/u)
    .map((value) => value.trim())
    .filter((value) => value !== '');
  return { values, unit: unit.trim() };
}

/**
 * listInput
 *
 * Args:    column: values one a row, as typed or pasted, and their unit
 * Returns: what the line's cell is sent as, "[12.1, 11.8] s"; the empty rows left out
 */
export function listInput(column: ListColumn): string {
  const values = column.values
    .map((value) => cellNumber(value) ?? value.trim())
    .filter((value) => value !== '');
  const unit = column.unit.trim();
  return `[${values.join(', ')}]${unit ? ` ${unit}` : ''}`;
}

/**
 * cellNumber
 *
 * Args:    text: a cell copied from a spreadsheet, "1 250,5" or "12.1"
 * Returns: it as a formula writes it, "1250.5"; undefined when it is no number
 */
export function cellNumber(text: string): string | undefined {
  const trimmed = text.trim();

  if (trimmed === '' || !CELL_NUMBER.test(trimmed)) {
    return undefined;
  }

  return trimmed
    .replace(/[ \u00a0\u202f']/gu, '')
    .replace(',', '.')
    .replace('\u2212', '-');
}

/**
 * pastedColumn
 *
 * Args:    text: what the clipboard holds
 * Returns: its numbers when it is a column of them (one a row, the empty rows left out), at least two;
 *          undefined for anything else, which is pasted as it always was
 */
export function pastedColumn(text: string): string[] | undefined {
  const rows = text
    .split(/\r?\n/u)
    .map((row) => row.trim())
    .filter((row) => row !== '');

  if (rows.length < 2) {
    return undefined;
  }

  const numbers = rows.map(cellNumber);
  return numbers.every((number) => number !== undefined) ? numbers : undefined;
}

/**
 * sparkPoints
 *
 * Args:    values: a list's first values; width, height: the spark line's box, in pixels
 * Returns: the points of its polyline, the smallest value at the bottom and the largest at the top
 */
export function sparkPoints(values: readonly number[], width: number, height: number): string {
  if (values.length === 0) {
    return '';
  }

  const least = Math.min(...values);
  const most = Math.max(...values);
  const span = most - least || 1;
  const step = values.length > 1 ? width / (values.length - 1) : 0;

  return values
    .map((value, at) => {
      const x = values.length > 1 ? at * step : width / 2;
      const y = most === least ? height / 2 : height - ((value - least) / span) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(' ');
}

/**
 * localValues
 *
 * Args:    values: numbers with points; decimal: whether this PC writes a comma between units and tenths
 * Returns: them as this PC writes them, "12,1"
 */
export function localValues(values: readonly string[], decimal = comma): string[] {
  return values.map((value) => withLocal(value, decimal));
}
