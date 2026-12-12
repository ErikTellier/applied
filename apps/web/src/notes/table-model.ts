// A note's Markdown table as cells to edit (docs/specs/notes.md, functionality 3): changed as a
// grid (cells, rows, columns, alignment, widths), then written back as Markdown, its columns lined
// up so that it reads well as text too. Widths set by hand are kept in a comment right under the
// table, "<!-- widths: 160 auto -->", which other Markdown readers leave unseen. Pure, so tested
// without an editor.
/** A column's alignment, null for none. */
export type Align = 'left' | 'center' | 'right' | null;

/** A table as cells: its header, its alignments, its rows and its widths. */
export interface Grid {
  header: string[];
  align: Align[];
  rows: string[][];
  // In pixels, null for as wide as the cells ask; none for all of them
  widths?: (number | null)[];
}

/** Narrower than this, a column is too narrow to type in, in pixels. */
export const MIN_WIDTH = 80;

const WIDTHS = /^\s*<!--\s*widths:\s*((?:\d+|auto)(?:\s+(?:\d+|auto))*)\s*-->\s*$/;

/**
 * widthsOf
 *
 * Args:    line: the line under a table
 * Returns: the widths its comment gives (null for auto), at least MIN_WIDTH; null when it is no
 *          such comment
 * Purpose: the columns' widths kept in the text
 */
export function widthsOf(line: string): (number | null)[] | null {
  const found = WIDTHS.exec(line);
  if (found === null) {
    return null;
  }
  return (found[1] ?? '')
    .split(/\s+/)
    .map((width) => (width === 'auto' ? null : Math.max(MIN_WIDTH, Number(width))));
}

export interface TextChange {
  from: number;
  to: number;
  insert: string;
}

// What differs between two texts: what is around it stays where it is
function changeOf(before: string, after: string, from: number): TextChange | null {
  if (before === after) {
    return null;
  }
  const shortest = Math.min(before.length, after.length);
  let start = 0;
  while (start < shortest && before[start] === after[start]) {
    start += 1;
  }
  let end = 0;
  while (end < shortest - start && before.at(-1 - end) === after.at(-1 - end)) {
    end += 1;
  }
  return {
    from: from + start,
    to: from + before.length - end,
    insert: after.slice(start, after.length - end),
  };
}

/**
 * lineChanges
 *
 * Args:    before, after: the table's Markdown before and after; from: where it starts in the text
 * Returns: the changes turning one into the other line by line, each the smallest that differs
 *          (whole when the count of lines changed)
 * Purpose: the cursor and what is around it stay where they are when a cell changes
 */
export function lineChanges(before: string, after: string, from: number): TextChange[] {
  const [oldLines, newLines] = [before.split('\n'), after.split('\n')];
  if (oldLines.length !== newLines.length) {
    const whole = changeOf(before, after, from);
    return whole === null ? [] : [whole];
  }
  const changes: TextChange[] = [];
  let lineFrom = from;
  oldLines.forEach((line, index) => {
    const change = changeOf(line, newLines[index] ?? '', lineFrom);
    if (change !== null) {
      changes.push(change);
    }
    lineFrom += line.length + 1;
  });
  return changes;
}

// A cell's text as written in a row: its pipes escaped, on one line
function escapeCell(text: string): string {
  return text.replace(/\r?\n/g, ' ').replace(/(?<!\\)\|/g, '\\|');
}

// Characters as they take room in a fixed-width font: wide ones (CJK, emoji) count twice
function width(text: string): number {
  let total = 0;
  for (const char of text) {
    total += /[ᄀ-ᅟ⺀-꓏가-힣豈-﫿︰-﹏＀-｠￠-￦]|\p{Extended_Pictographic}/u.test(char) ? 2 : 1;
  }
  return total;
}

function delimiter(align: Align, size: number): string {
  // As wide as its column: the colons take room among the dashes
  const dashes = '-'.repeat(Math.max(1, size - (align === 'center' ? 2 : align === null ? 0 : 1)));
  switch (align) {
    case 'left':
      return `:${dashes}`;
    case 'center':
      return `:${dashes}:`;
    case 'right':
      return `${dashes}:`;
    case null:
      return dashes;
  }
}

/**
 * toMarkdown
 *
 * Args:    grid: the table's cells, alignments and widths
 * Returns: its Markdown, the columns padded to line up (wide characters counted twice), the widths'
 *          comment under it when one is set
 * Purpose: a table written back from its grid
 */
export function toMarkdown(grid: Grid): string {
  const columns = grid.header.length;
  const cells = [grid.header, ...grid.rows].map((row) =>
    Array.from({ length: columns }, (_, index) => escapeCell(row[index] ?? '')),
  );
  const sizes = Array.from({ length: columns }, (_, index) =>
    Math.max(3, ...cells.map((row) => width(row[index] ?? ''))),
  );
  const pad = (text: string, index: number): string => {
    const room = (sizes[index] ?? 3) - width(text);
    const align = grid.align[index] ?? null;
    if (align === 'right') {
      return ' '.repeat(room) + text;
    }
    if (align === 'center') {
      const left = Math.floor(room / 2);
      return ' '.repeat(left) + text + ' '.repeat(room - left);
    }
    return text + ' '.repeat(room);
  };
  const line = (row: string[]): string => `| ${row.map(pad).join(' | ')} |`;
  const [header = [], ...rows] = cells;
  const widths = Array.from({ length: columns }, (_, index) => grid.widths?.[index] ?? null);
  const written = widths.map((width) => (width === null ? 'auto' : String(Math.round(width))));
  return [
    line(header),
    `| ${sizes.map((size, index) => delimiter(grid.align[index] ?? null, size)).join(' | ')} |`,
    ...rows.map(line),
    ...(widths.some((width) => width !== null) ? [`<!-- widths: ${written.join(' ')} -->`] : []),
  ].join('\n');
}

/**
 * setCell
 *
 * Args:    grid: a table; row: its row (-1 the header); column: its column; text: the new text
 * Returns: the table with that cell changed
 * Purpose: a cell typed in
 */
export function setCell(grid: Grid, row: number, column: number, text: string): Grid {
  if (row < 0) {
    return { ...grid, header: grid.header.map((cell, index) => (index === column ? text : cell)) };
  }
  return {
    ...grid,
    rows: grid.rows.map((cells, at) =>
      at === row ? cells.map((cell, index) => (index === column ? text : cell)) : cells,
    ),
  };
}

/**
 * insertRow
 *
 * Args:    grid: a table; at: where among the rows (0 first, rows.length last)
 * Returns: the table with an empty row there
 * Purpose: the grid's + and its menu's Insert row
 */
export function insertRow(grid: Grid, at: number): Grid {
  const rows = [...grid.rows];
  rows.splice(
    Math.max(0, Math.min(at, rows.length)),
    0,
    grid.header.map(() => ''),
  );
  return { ...grid, rows };
}

/**
 * deleteRow
 *
 * Args:    grid: a table; at: the row
 * Returns: the table without it
 * Purpose: the menu's Delete row
 */
export function deleteRow(grid: Grid, at: number): Grid {
  return { ...grid, rows: grid.rows.filter((_, index) => index !== at) };
}

/**
 * moveRow
 *
 * Args:    grid: a table; at: the row; by: -1 up, 1 down
 * Returns: the table with the row moved, unchanged at an edge
 * Purpose: the menu's Move row
 */
export function moveRow(grid: Grid, at: number, by: -1 | 1): Grid {
  const to = at + by;
  if (to < 0 || to >= grid.rows.length) {
    return grid;
  }
  const rows = [...grid.rows];
  const [row] = rows.splice(at, 1);
  rows.splice(to, 0, row ?? []);
  return { ...grid, rows };
}

/**
 * insertColumn
 *
 * Args:    grid: a table; at: where (0 first, header.length last); name: its header
 * Returns: the table with an empty column there
 * Purpose: the grid's + and its menu's Insert column
 */
export function insertColumn(grid: Grid, at: number, name = 'Column'): Grid {
  const index = Math.max(0, Math.min(at, grid.header.length));
  const insert = <T>(list: readonly T[], value: T): T[] => [
    ...list.slice(0, index),
    value,
    ...list.slice(index),
  ];
  return {
    header: insert(grid.header, name),
    align: insert(grid.align, null),
    rows: grid.rows.map((row) => insert(row, '')),
    ...(grid.widths === undefined ? {} : { widths: insert(grid.widths, null) }),
  };
}

/**
 * deleteColumn
 *
 * Args:    grid: a table; at: the column
 * Returns: the table without it; the last column stays
 * Purpose: the menu's Delete column
 */
export function deleteColumn(grid: Grid, at: number): Grid {
  if (grid.header.length <= 1) {
    return grid;
  }
  const drop = <T>(list: readonly T[]): T[] => list.filter((_, index) => index !== at);
  return {
    header: drop(grid.header),
    align: drop(grid.align),
    rows: grid.rows.map(drop),
    ...(grid.widths === undefined ? {} : { widths: drop(grid.widths) }),
  };
}

/**
 * moveColumn
 *
 * Args:    grid: a table; at: the column; by: -1 left, 1 right
 * Returns: the table with the column moved, unchanged at an edge
 * Purpose: the menu's Move column
 */
export function moveColumn(grid: Grid, at: number, by: -1 | 1): Grid {
  const to = at + by;
  if (to < 0 || to >= grid.header.length) {
    return grid;
  }
  const move = <T>(list: readonly T[]): T[] => {
    const copy = [...list];
    const [item] = copy.splice(at, 1);
    if (item !== undefined) {
      copy.splice(to, 0, item);
    }
    return copy;
  };
  return {
    header: move(grid.header),
    align: move(grid.align),
    rows: grid.rows.map(move),
    ...(grid.widths === undefined ? {} : { widths: move(grid.widths) }),
  };
}

/**
 * setAlign
 *
 * Args:    grid: a table; column: the column; align: its alignment (null for none)
 * Returns: the table with the column so aligned
 * Purpose: the menu's alignments
 */
export function setAlign(grid: Grid, column: number, align: Align): Grid {
  return {
    ...grid,
    align: grid.header.map((_, index) => (index === column ? align : (grid.align[index] ?? null))),
  };
}

/**
 * setWidth
 *
 * Args:    grid: a table; column: the column; width: in pixels, null for as wide as its cells ask
 * Returns: the table with that width (at least MIN_WIDTH)
 * Purpose: a column's edge dragged
 */
export function setWidth(grid: Grid, column: number, width: number | null): Grid {
  return {
    ...grid,
    widths: grid.header.map((_, index) =>
      index === column
        ? width === null
          ? null
          : Math.max(MIN_WIDTH, Math.round(width))
        : (grid.widths?.[index] ?? null),
    ),
  };
}

// Numbers compared as numbers, the rest as text read by a person ("item 2" before "item 10")
function compareCells(a: string, b: string): number {
  const number = /^-?\d+(?:[.,]\d+)?$/;
  if (number.test(a) && number.test(b)) {
    return Number(a.replace(',', '.')) - Number(b.replace(',', '.'));
  }
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
}

/**
 * sortRows
 *
 * Args:    grid: a table; column: the column sorted by; descending: the order
 * Returns: the table with its rows sorted (numbers as numbers, the rest as read by a person, empty
 *          cells last either way; equal rows keep their order)
 * Purpose: the menu's Sort
 */
export function sortRows(grid: Grid, column: number, descending: boolean): Grid {
  const valueOf = (row: readonly string[]): string => (row[column] ?? '').trim();
  return {
    ...grid,
    rows: [...grid.rows].sort((a, b) => {
      const valueA = valueOf(a);
      const valueB = valueOf(b);
      if (valueA === '' || valueB === '') {
        return Number(valueA === '') - Number(valueB === '');
      }
      const order = compareCells(valueA, valueB);
      return descending ? -order : order;
    }),
  };
}
