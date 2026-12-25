// A small table of a whiteboard (docs/specs/one-simple-app.md, items 21 and 22): one brick, its cells in
// its text. The text starts with a character of Unicode's private use that nobody types, then its columns
// (each its width and the letter of its alignment, none when it follows what it holds) and the fills of
// its cells; then a line a row, its cells apart by tabs, as a spreadsheet copies them. The first row is
// its head. A table of a database page is another thing (board.database.ts): this one is called a grid
// everywhere in the code. The Rust twin is crates/applied-contracts/src/grid.rs; both read the shared
// cases of fixtures/grids.json.
import { ALIGN_CENTER, ALIGN_LEFT, ALIGN_RIGHT, MAX_PAINT } from './board.brick.js';

/** What a grid's text starts with. */
export const GRID_MARK = '\u{E00A}';

/** The most columns and rows of a grid, its head with them. */
export const MAX_GRID_COLUMNS = 50;
export const MAX_GRID_ROWS = 500;

/** The longest text of a cell and of a whole grid, in characters (code points). */
export const MAX_CELL_LENGTH = 1000;
export const MAX_GRID_LENGTH = 100_000;

/** The least and the most a column is wide, in board units. */
export const MIN_COLUMN_WIDTH = 24;
export const MAX_COLUMN_WIDTH = 2000;

/**
 * GridColumn
 *
 * Usage:  a column: its width in board units, and its alignment (ALIGN_*), undefined for one that follows
 *         what it holds: at the right for numbers alone, else at the left.
 */
export interface GridColumn {
  width: number;
  align?: number | undefined;
}

/** A cell: its words, on one line, and its fill, a paint, undefined for none of its own. */
export interface GridCell {
  text: string;
  fill?: number | undefined;
}

/** A grid: its columns, then its rows, the first its head, each with a cell a column. */
export interface Grid {
  columns: GridColumn[];
  rows: GridCell[][];
}

// The characters of Unicode's private use, which mark a formula, a link or a grid (board.rich-text.ts): none is in a
// cell, whose words are plain, so nothing that looks for them in the texts takes a grid for one of its own
const MARKS = /[\u{E000}-\u{F8FF}]/u;

// The letters of the alignments, by value: centred, left, right
const LETTERS = ['c', 'l', 'r'];
const COLUMN = /^([1-9]\d{0,3})([clr]?)$/;
const FILL = /^(0|[1-9]\d{0,2})\.(0|[1-9]\d?)=(0|[1-9]\d{0,2})$/;

/**
 * readGrid
 *
 * Args:    text: a brick's
 * Returns: the grid it holds; undefined for a text that is none, or is not written as writeGrid writes it
 */
export function readGrid(text: string): Grid | undefined {
  if (!text.startsWith(GRID_MARK) || text.includes('\r') || MARKS.test(text.slice(1))) {
    return undefined;
  }

  const [head = '', ...lines] = text.slice(1).split('\n');
  const [said = '', painted, ...more] = head.split(';');
  const columns: GridColumn[] = [];

  for (const one of said.split(' ')) {
    const [, width, letter] = COLUMN.exec(one) ?? [];
    const wide = Number(width);

    if (width === undefined || wide < MIN_COLUMN_WIDTH || wide > MAX_COLUMN_WIDTH) {
      return undefined;
    }

    columns.push(letter ? { width: wide, align: LETTERS.indexOf(letter) } : { width: wide });
  }

  const rows = lines.map((line) => line.split('\t').map((cell): GridCell => ({ text: cell })));

  if (
    more.length > 0 ||
    columns.length > MAX_GRID_COLUMNS ||
    rows.length < 1 ||
    rows.length > MAX_GRID_ROWS ||
    rows.some(
      (row) =>
        row.length !== columns.length ||
        row.some(
          (cell) => cell.text.length > MAX_CELL_LENGTH && longer(cell.text, MAX_CELL_LENGTH),
        ),
    ) ||
    (text.length > MAX_GRID_LENGTH && longer(text, MAX_GRID_LENGTH))
  ) {
    return undefined;
  }

  // The fills, row after row: written one way, so that a text is known to be the same by its letters
  let last = -1;

  for (const one of painted === undefined ? [] : painted.split(' ')) {
    const [, row, column, paint] = FILL.exec(one) ?? [];
    const place = Number(row) * MAX_GRID_COLUMNS + Number(column);
    const cell = rows[Number(row)]?.[Number(column)];

    if (!cell || !(place > last) || Number(paint) > MAX_PAINT) {
      return undefined;
    }

    cell.fill = Number(paint);
    last = place;
  }

  return { columns, rows };
}

// In code points, as the server counts (a Rust char)
const longer = (text: string, most: number): boolean => Array.from(text).length > most;

/**
 * writeGrid
 *
 * Args:    grid: a grid, its cells' words on one line each (cellText)
 * Returns: the text that holds it, which readGrid reads back
 */
export function writeGrid({ columns, rows }: Grid): string {
  const fills = rows.flatMap((row, r) =>
    row.flatMap(({ fill }, c) =>
      fill === undefined ? [] : [`${String(r)}.${String(c)}=${String(fill)}`],
    ),
  );
  const said = columns.map(
    ({ width, align }) => String(width) + (align === undefined ? '' : (LETTERS[align] ?? '')),
  );

  return [
    `${GRID_MARK}${said.join(' ')}${fills.length > 0 ? `;${fills.join(' ')}` : ''}`,
    ...rows.map((row) => row.map(({ text }) => text).join('\t')),
  ].join('\n');
}

/**
 * cellText
 *
 * Args:    text: what is typed or pasted in a cell
 * Returns: it as a cell holds it: on one line, no tab nor mark, of MAX_CELL_LENGTH characters at most
 */
export function cellText(text: string): string {
  return Array.from(text.replace(/[\t\r\n\u{E000}-\u{F8FF}]+/gu, ' ').trim())
    .slice(0, MAX_CELL_LENGTH)
    .join('');
}

/**
 * gridPlain
 *
 * Args:    text: a brick's
 * Returns: a grid's cells alone, a line a row, apart by tabs; any other text as it is
 */
export function gridPlain(text: string): string {
  return text.startsWith(GRID_MARK) ? text.slice(text.indexOf('\n') + 1) : text;
}

// A number as people write one: a sign, a currency before it or after it, or a percent
const NUMBER = /^[-+\u2212]?[€$£¥]? ?\d(?:[\d.,'\u2019 \u00a0\u202f]*\d)? ?[%€$£¥]?$/;

/**
 * isNumberCell
 *
 * Args:    text: a cell's
 * Returns: whether it is a number: "96 €", "-3.5", "1 200,50", "12 %"; not "4 motors"
 */
export function isNumberCell(text: string): boolean {
  return NUMBER.test(text);
}

/**
 * columnAlign
 *
 * Args:    grid; column: one of its columns'
 * Returns: how its cells are aligned (ALIGN_LEFT, ALIGN_CENTER or ALIGN_RIGHT): as it says, else at the
 *          right when what is under its head is numbers alone, one at least
 */
export function columnAlign({ columns, rows }: Grid, column: number): number {
  const said = columns[column]?.align;

  if (said !== undefined) {
    return said === ALIGN_CENTER || said === ALIGN_RIGHT ? said : ALIGN_LEFT;
  }

  const held = rows
    .slice(1)
    .map((row) => row[column]?.text ?? '')
    .filter((text) => text !== '');
  return held.length > 0 && held.every(isNumberCell) ? ALIGN_RIGHT : ALIGN_LEFT;
}
