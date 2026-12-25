// What is changed in a small table (docs/specs/one-simple-app.md, items 21 and 22), apart from the page: its
// cells written, its rows and columns added, taken away and moved, the cells of a spreadsheet read and
// written as tab-separated text. Each gives another table and leaves the one it is given.
import { BORDER_THIN, COLOR_INK, SHAPE_GRID } from '@applied/contracts/brick';
import {
  cellText,
  type Grid,
  type GridCell,
  type GridColumn,
  MAX_COLUMN_WIDTH,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  MIN_COLUMN_WIDTH,
  writeGrid,
} from '@applied/contracts/grid';
import { newBrick } from './creation.js';
import type { BrickFields } from '@applied/contracts/change';

/** A new column's width, in board units. */
const NEW_COLUMN = 140;

// The fill, the colour and the width of a new table's lines: white, Grey, a unit
const GRID_FILL = 0;
const LINES_COLOR = 1;
const LINES_HALVES = 2;

/** A cell, by its row and its column. */
export interface CellAt {
  row: number;
  column: number;
}

/** A rectangle of cells, its ends within it. */
export interface CellRange {
  top: number;
  left: number;
  bottom: number;
  right: number;
}

/**
 * rangeOf
 *
 * Args:    from, to: two cells
 * Returns: the cells between them
 */
export const rangeOf = (from: CellAt, to: CellAt): CellRange => ({
  top: Math.min(from.row, to.row),
  left: Math.min(from.column, to.column),
  bottom: Math.max(from.row, to.row),
  right: Math.max(from.column, to.column),
});

const inside = ({ top, left, bottom, right }: CellRange, row: number, column: number): boolean =>
  row >= top && row <= bottom && column >= left && column <= right;

/**
 * withCells
 *
 * Args:    grid; range: the cells changed; change: given each and its place, what it becomes
 * Returns: the table with them changed
 */
export const withCells = (
  grid: Grid,
  range: CellRange,
  change: (cell: GridCell, at: CellAt) => GridCell,
): Grid => ({
  columns: grid.columns,
  rows: grid.rows.map((row, r) =>
    r < range.top || r > range.bottom
      ? row
      : row.map((cell, c) => (inside(range, r, c) ? change(cell, { row: r, column: c }) : cell)),
  ),
});

/** The rows, or the columns, of a table: what a command of its menu is about. */
export type Line = 'row' | 'column';

/**
 * inserted
 *
 * Args:    grid; line; at: where the new one goes
 * Returns: the table with an empty row or column there; as it was when it has as many as it may
 */
export function inserted(grid: Grid, line: Line, at: number): Grid {
  if (line === 'row') {
    return grid.rows.length >= MAX_GRID_ROWS
      ? grid
      : { ...grid, rows: grid.rows.toSpliced(at, 0, emptyRow(grid.columns.length)) };
  }

  return grid.columns.length >= MAX_GRID_COLUMNS
    ? grid
    : {
        columns: grid.columns.toSpliced(at, 0, { width: NEW_COLUMN }),
        rows: grid.rows.map((row) => row.toSpliced(at, 0, { text: '' })),
      };
}

const emptyRow = (columns: number): GridCell[] =>
  Array.from({ length: columns }, () => ({ text: '' }));

/**
 * removed
 *
 * Args:    grid; line; from, to: the first and the last taken away
 * Returns: the table without them; as it was when none would be left
 */
export function removed(grid: Grid, line: Line, from: number, to: number): Grid {
  const count = to - from + 1;

  if (count >= (line === 'row' ? grid.rows.length : grid.columns.length)) {
    return grid;
  }

  return line === 'row'
    ? { ...grid, rows: grid.rows.toSpliced(from, count) }
    : {
        columns: grid.columns.toSpliced(from, count),
        rows: grid.rows.map((row) => row.toSpliced(from, count)),
      };
}

/**
 * shifted
 *
 * Args:    grid; line; at: a row or a column; to: the place it goes to
 * Returns: the table with it there, the others in their order; as it was for a place it has not
 */
export function shifted(grid: Grid, line: Line, at: number, to: number): Grid {
  if (to < 0 || to >= (line === 'row' ? grid.rows.length : grid.columns.length)) {
    return grid;
  }

  const go = <T>(from: readonly T[]): T[] => {
    const left = from.toSpliced(at, 1);
    return left.toSpliced(to, 0, ...from.slice(at, at + 1));
  };

  return line === 'row'
    ? { ...grid, rows: go(grid.rows) }
    : { columns: go(grid.columns), rows: grid.rows.map(go) };
}

/**
 * wideAs
 *
 * Args:    grid; width: its brick's
 * Returns: the table with its columns' widths as they are drawn, in whole units: they were its brick's shares
 */
export function wideAs(grid: Grid, width: number): Grid {
  const total = wide(grid);
  return {
    ...grid,
    columns: grid.columns.map((column) => sized(column, (column.width / total) * width)),
  };
}

/** A table's columns' widths together: its brick's, once wideAs. */
export const wide = (grid: Grid): number =>
  grid.columns.reduce((sum, column) => sum + column.width, 0);

/**
 * sized
 *
 * Args:    column; width: asked of it
 * Returns: the column that wide, within what a column may be
 */
export const sized = (column: GridColumn, width: number): GridColumn => ({
  ...column,
  width: Math.min(MAX_COLUMN_WIDTH, Math.max(MIN_COLUMN_WIDTH, Math.round(width))),
});

/**
 * readCells
 *
 * Args:    text: pasted
 * Returns: its cells, a line a row, apart by tabs, as a spreadsheet copies them: a cell in quotes may hold tabs,
 *          ends of lines and doubled quotes; each on one line
 */
export function readCells(text: string): string[][] {
  const rows: string[][] = [[]];
  const cell = /(?:"((?:[^"]|"")*)"(?=[\t\r\n]|$)|([^\t\r\n]*))(\t|\r\n|\r|\n|$)/gy;

  for (;;) {
    const [, quoted, plain, end] = cell.exec(text) ?? [];
    rows[rows.length - 1]?.push(cellText(quoted?.replaceAll('""', '"') ?? plain ?? ''));

    // The end of the last line is not a row more
    if (!end || (end !== '\t' && cell.lastIndex >= text.length)) {
      return rows;
    }

    if (end !== '\t') {
      rows.push([]);
    }
  }
}

/**
 * writeCells
 *
 * Args:    grid; range: of its cells
 * Returns: them as a spreadsheet pastes them, which readCells reads back
 */
export const writeCells = (grid: Grid, { top, left, bottom, right }: CellRange): string =>
  grid.rows
    .slice(top, bottom + 1)
    .map((row) =>
      row
        .slice(left, right + 1)
        .map(({ text }) => (text.startsWith('"') ? `"${text.replaceAll('"', '""')}"` : text))
        .join('\t'),
    )
    .join('\n');

/**
 * filled
 *
 * Args:    grid; at: a cell; cells: pasted there
 * Returns: the table with them from that cell on, grown to hold them, as far as a table goes
 */
export function filled(grid: Grid, at: CellAt, cells: readonly (readonly string[])[]): Grid {
  const across = Math.max(...cells.map((row) => row.length));
  const columns = grid.columns.slice();
  const rows = grid.rows.slice();

  while (columns.length < Math.min(at.column + across, MAX_GRID_COLUMNS)) {
    columns.push({ width: NEW_COLUMN });
  }

  while (rows.length < Math.min(at.row + cells.length, MAX_GRID_ROWS)) {
    rows.push([]);
  }

  return {
    columns,
    rows: rows.map((row, r) =>
      columns.map((_, c): GridCell => {
        const cell = row[c] ?? { text: '' };
        const text = cells[r - at.row]?.[c - at.column];
        return text === undefined ? cell : { ...cell, text };
      }),
    ),
  };
}

/**
 * gridBrick
 *
 * Args:    cells: a table's; 3 empty rows of 3 when left out
 * Returns: the brick of a new table that holds them, at 0, 0, its height to be fitted
 */
export function gridBrick(cells?: readonly (readonly string[])[]): BrickFields {
  const origin = { x: 0, y: 0 };
  const three = Array.from({ length: 3 }, () => ['', '', '']);
  const grid = filled({ columns: [], rows: [] }, { row: 0, column: 0 }, cells ?? three);

  return {
    ...newBrick(origin, origin, false, SHAPE_GRID),
    x: 0,
    y: 0,
    width: wide(grid),
    fill: GRID_FILL,
    color: COLOR_INK,
    border: BORDER_THIN,
    borderWidth: LINES_HALVES,
    strokeColor: LINES_COLOR,
    text: writeGrid(grid),
  };
}
