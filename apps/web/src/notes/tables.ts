// A note's Markdown tables (docs/specs/notes.md, functionality 3), read from the text and drawn as
// grids to edit in place: each cell shows its Markdown drawn and is typed in as text; Tab, Enter
// and the arrows go from cell to cell; + adds a row or a column; a cell's menu adds, moves, aligns,
// sorts and deletes rows and columns; a column's edge sets its width. Every change is written back
// as the table's Markdown (table-model.ts). "Edit as Markdown" shows the table as written until
// the cursor leaves it.
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
  type Transaction,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import {
  deleteColumn,
  deleteRow,
  insertColumn,
  insertRow,
  moveColumn,
  MIN_WIDTH,
  moveRow,
  setAlign,
  setCell,
  setWidth,
  sortRows,
  lineChanges,
  toMarkdown,
  widthsOf,
  type Align,
  type Grid,
} from './table-model.js';

export type { Align };

export interface TableCell {
  text: string;
  // Where the cell's text starts (where an empty cell would be written)
  from: number;
}

export interface MarkdownTable {
  from: number;
  to: number;
  header: TableCell[];
  align: Align[];
  rows: TableCell[][];
  // From the comment line right under it ("<!-- widths: 160 auto -->"), which to takes in
  widths: (number | null)[] | null;
}

// The cells of a row "| a | b |", the leading and trailing pipes optional; "\|" stays in a cell
function cellsOf(text: string, offset: number): TableCell[] {
  const cells: TableCell[] = [];
  let start = 0;
  let end = text.length;
  const leading = /^\s*\|/.exec(text);
  if (leading !== null) {
    start = leading[0].length;
  }
  const trailing = /(?<!\\)\|\s*$/.exec(text.slice(start));
  if (trailing !== null) {
    end = start + trailing.index;
  }
  const pipe = /(?<!\\)\|/g;
  const body = text.slice(start, end);
  let from = 0;
  for (const part of [...body.split(pipe)]) {
    const spaces = /^\s*/.exec(part)?.[0].length ?? 0;
    const value = part.trim();
    // An empty cell: right after the space that follows its pipe
    const at = value === '' ? Math.min(1, part.length) : spaces;
    cells.push({ text: value.replace(/\\\|/g, '|'), from: offset + start + from + at });
    from += part.length + 1;
  }
  return cells;
}

function alignOf(cell: string): Align {
  const left = cell.startsWith(':');
  const right = cell.endsWith(':');
  return left && right ? 'center' : right ? 'right' : left ? 'left' : null;
}

/**
 * tablesOf
 *
 * Args:    state: the editor's state
 * Returns: the tables of the note, in order, with their cells, alignments and widths and where each
 *          cell lies
 * Purpose: the grids drawn, and the tests
 */
export function tablesOf(state: EditorState): MarkdownTable[] {
  const tree = ensureSyntaxTree(state, state.doc.length, 50) ?? syntaxTree(state);
  const tables: MarkdownTable[] = [];
  tree.iterate({
    enter(node) {
      if (node.name !== 'Table') {
        return;
      }
      const lines: { text: string; from: number }[] = [];
      const first = state.doc.lineAt(node.from).number;
      const last = state.doc.lineAt(node.to).number;
      for (let number = first; number <= last; number += 1) {
        const line = state.doc.line(number);
        lines.push({ text: line.text, from: line.from });
      }
      const [head, delimiter, ...body] = lines;
      if (head === undefined || delimiter === undefined) {
        return false;
      }
      const header = cellsOf(head.text, head.from);
      const under = last < state.doc.lines ? state.doc.line(last + 1) : null;
      const widths = under === null ? null : widthsOf(under.text);
      tables.push({
        from: head.from,
        to: widths === null || under === null ? state.doc.line(last).to : under.to,
        widths,
        header,
        align: cellsOf(delimiter.text, delimiter.from).map((cell) => alignOf(cell.text)),
        rows: body.map((line) => {
          const cells = cellsOf(line.text, line.from);
          // As many cells as the header: missing ones empty at the end of the line
          return header.map(
            (_, index) => cells[index] ?? { text: '', from: line.from + line.text.length },
          );
        }),
      });
      return false;
    },
  });
  return tables;
}

/**
 * cellStart
 *
 * Args:    table: a table; row: its row (-1 the header); column: its column
 * Returns: where the cell starts in the text; null when there is no such cell
 * Purpose: the cursor put in a cell
 */
export function cellStart(table: MarkdownTable, row: number, column: number): number | null {
  const cells = row < 0 ? table.header : table.rows[row];
  return cells?.[column]?.from ?? null;
}

/**
 * cellAt
 *
 * Args:    table: a table; position: a position of the text
 * Returns: the row (-1 the header) and column of the cell it is in; null before the table
 * Purpose: the cell the editor's cursor comes into
 */
export function cellAt(
  table: MarkdownTable,
  position: number,
): { row: number; column: number } | null {
  let found: { row: number; column: number } | null = null;
  [table.header, ...table.rows].forEach((cells, index) => {
    cells.forEach((cell, column) => {
      if (cell.from <= position) {
        found = { row: index - 1, column };
      }
    });
  });
  return found;
}

export type Inline =
  | { kind: 'text' | 'strong' | 'em' | 'code' | 'strike'; text: string }
  | { kind: 'link'; text: string; href: string };

const INLINE =
  /\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`]+)`|\*(.+?)\*|_(.+?)_|\[([^\]]+)\]\(([^)\s]+)\)/g;

/**
 * inlineOf
 *
 * Args:    text: a cell's text
 * Returns: its inline Markdown in pieces (text, strong, emphasis, code, struck, links)
 * Purpose: a cell drawn without an editor of its own
 */
export function inlineOf(text: string): Inline[] {
  const pieces: Inline[] = [];
  let at = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > at) {
      pieces.push({ kind: 'text', text: text.slice(at, match.index) });
    }
    const [, strong, strong2, strike, code, em, em2, label, href] = match;
    if (strong !== undefined || strong2 !== undefined) {
      pieces.push({ kind: 'strong', text: strong ?? strong2 ?? '' });
    } else if (strike !== undefined) {
      pieces.push({ kind: 'strike', text: strike });
    } else if (code !== undefined) {
      pieces.push({ kind: 'code', text: code });
    } else if (em !== undefined || em2 !== undefined) {
      pieces.push({ kind: 'em', text: em ?? em2 ?? '' });
    } else {
      pieces.push({ kind: 'link', text: label ?? '', href: href ?? '' });
    }
    at = match.index + match[0].length;
  }
  if (at < text.length) {
    pieces.push({ kind: 'text', text: text.slice(at) });
  }
  return pieces;
}

const TAGS = { strong: 'strong', em: 'em', code: 'code', strike: 's', link: 'a' } as const;

function fillCell(cell: HTMLElement, text: string): void {
  for (const piece of inlineOf(text)) {
    if (piece.kind === 'text') {
      cell.append(piece.text);
      continue;
    }
    const element = document.createElement(TAGS[piece.kind]);
    element.textContent = piece.text;
    if (piece.kind === 'link' && /^(https?:|mailto:)/i.test(piece.href)) {
      element.setAttribute('href', piece.href);
      element.setAttribute('target', '_blank');
      element.setAttribute('rel', 'noopener');
    }
    cell.append(element);
  }
}

/** The table starting there shown as written; -1: none (the editor left). */
export const editTableAsMarkdown = StateEffect.define<number>();

// Where the table shown as written starts, while the cursor is in it and the editor has the focus
const rawTable = StateField.define<number | null>({
  create: () => null,
  update(value, transaction) {
    for (const effect of transaction.effects) {
      if (effect.is(editTableAsMarkdown)) {
        return effect.value < 0 ? null : effect.value;
      }
    }
    if (value === null) {
      return null;
    }
    const from = transaction.changes.mapPos(value);
    const table = tablesOf(transaction.state).find((item) => item.from === from);
    const inside = transaction.state.selection.ranges.some(
      (range) => table !== undefined && range.to >= table.from && range.from <= table.to,
    );
    return inside ? from : null;
  },
});

function gridOf(table: MarkdownTable): Grid {
  return {
    header: table.header.map((cell) => cell.text),
    align: table.align.slice(0, table.header.length),
    rows: table.rows.map((row) => row.map((cell) => cell.text)),
    ...(table.widths === null
      ? {}
      : { widths: table.header.map((_, index) => table.widths?.[index] ?? null) }),
  };
}

// The header cells as wide as the grid asks (none: as wide as the cells)
function applyWidths(wrap: HTMLElement, grid: Grid): void {
  wrap.querySelectorAll<HTMLElement>('th[data-column]').forEach((cell) => {
    const width = grid.widths?.[Number(cell.dataset['column'])] ?? null;
    const value = width === null ? '' : `${String(width)}px`;
    cell.style.width = value;
    cell.style.minWidth = value;
    cell.style.maxWidth = value;
  });
}

// The cell to focus once the table is drawn again (after rows or columns changed)
let pendingFocus: { from: number; row: number; column: number } | null = null;

// The table each grid on screen stands for, kept up to date as it is redrawn in place
const shown = new WeakMap<HTMLElement, MarkdownTable>();

interface MenuItem {
  label: string;
  run: () => void;
}

class GridWidget extends WidgetType {
  readonly table: MarkdownTable;
  readonly key: string;

  constructor(table: MarkdownTable) {
    super();
    this.table = table;
    this.key = JSON.stringify(gridOf(table));
  }

  override eq(other: GridWidget): boolean {
    return other.key === this.key && other.table.from === this.table.from;
  }

  toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement('div');
    wrap.className = 'cm-md-grid cm-table-editor';
    shown.set(wrap, this.table);
    build(wrap, view, this.table);
    focusFromSelection(wrap, view, this.table);
    return wrap;
  }

  // Cells changed in place, so that the one being typed in keeps the focus; a table of another
  // shape is drawn anew
  override updateDOM(dom: HTMLElement, view: EditorView): boolean {
    const before = shown.get(dom);
    if (
      before?.header.length !== this.table.header.length ||
      before.rows.length !== this.table.rows.length
    ) {
      return false;
    }
    shown.set(dom, this.table);
    const grid = gridOf(this.table);
    dom.querySelectorAll<HTMLElement>('[data-row]').forEach((cell) => {
      const row = Number(cell.dataset['row']);
      const column = Number(cell.dataset['column']);
      const text = row < 0 ? grid.header[column] : grid.rows[row]?.[column];
      const input = cell.querySelector('input');
      const drawn = cell.querySelector<HTMLElement>('.cm-table-view');
      if (text === undefined || input === null || drawn === null) {
        return;
      }
      if (document.activeElement !== input) {
        input.value = text;
      }
      drawn.replaceChildren();
      fillCell(drawn, text);
      const align = grid.align[column] ?? null;
      cell.style.textAlign = align ?? '';
    });
    applyWidths(dom, grid);
    focusFromSelection(dom, view, this.table);
    return true;
  }

  override get estimatedHeight(): number {
    return 40 + 34 * (this.table.rows.length + 1);
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

// The table as it is now in the text, from its grid on screen
function current(view: EditorView, wrap: HTMLElement): MarkdownTable | undefined {
  const from = view.posAtDOM(wrap);
  return tablesOf(view.state).find((table) => table.from === from) ?? shown.get(wrap);
}

// A change of the grid written back as the table's Markdown; focus: the cell to type in next
function commit(
  view: EditorView,
  wrap: HTMLElement,
  change: (grid: Grid) => Grid,
  focus: { row: number; column: number } | null = null,
): void {
  const table = current(view, wrap);
  if (table === undefined) {
    return;
  }
  const insert = toMarkdown(change(gridOf(table)));
  pendingFocus = focus === null ? null : { from: table.from, ...focus };
  view.dispatch({
    changes: lineChanges(view.state.sliceDoc(table.from, table.to), insert, table.from),
    userEvent: 'input.table',
  });
  // Same shape: drawn in place, the focus moved here
  if (focus !== null) {
    focusCell(wrap, focus.row, focus.column);
  }
}

// The cursor back in the text, before or after the table
function leave(view: EditorView, wrap: HTMLElement, side: 'before' | 'after'): void {
  const table = current(view, wrap);
  if (table === undefined) {
    return;
  }
  view.focus();
  if (side === 'before') {
    view.dispatch({ selection: { anchor: Math.max(0, table.from - 1) }, scrollIntoView: true });
  } else if (table.to < view.state.doc.length) {
    view.dispatch({ selection: { anchor: table.to + 1 }, scrollIntoView: true });
  } else {
    view.dispatch({
      changes: { from: table.to, insert: '\n' },
      selection: { anchor: table.to + 1 },
      scrollIntoView: true,
    });
  }
}

// The cell typed in: reached from the keyboard its text selected, as in a spreadsheet; clicked,
// the cursor at its end
function focusCell(wrap: HTMLElement, row: number, column: number, selectAll = true): boolean {
  const cell = wrap.querySelector<HTMLElement>(
    `[data-row="${String(row)}"][data-column="${String(column)}"]`,
  );
  const input = cell?.querySelector('input');
  if (cell === null || input === null || input === undefined) {
    return false;
  }
  cell.classList.add('editing');
  input.focus();
  if (selectAll) {
    input.select();
  } else {
    input.setSelectionRange(input.value.length, input.value.length);
  }
  return true;
}

// The cursor of the editor come into the table (by the arrows): the cell it is at takes it
function focusFromSelection(wrap: HTMLElement, view: EditorView, table: MarkdownTable): void {
  const wanted = pendingFocus;
  if (wanted !== null && wanted.from === table.from) {
    pendingFocus = null;
    requestAnimationFrame(() => {
      focusCell(wrap, wanted.row, wanted.column);
    });
    return;
  }
  const { head } = view.state.selection.main;
  if (!view.hasFocus || head < table.from || head > table.to) {
    return;
  }
  const row = head === table.to && table.rows.length > 0 ? table.rows.length - 1 : -1;
  requestAnimationFrame(() => {
    focusCell(wrap, row, 0);
  });
}

function build(wrap: HTMLElement, view: EditorView, table: MarkdownTable): void {
  const grid = gridOf(table);
  const columns = grid.header.length;
  const element = document.createElement('table');
  const cellOf = (row: number, column: number, text: string): HTMLElement => {
    const cell = document.createElement(row < 0 ? 'th' : 'td');
    cell.dataset['row'] = String(row);
    cell.dataset['column'] = String(column);
    const align = grid.align[column] ?? null;
    if (align !== null) {
      cell.style.textAlign = align;
    }
    const drawn = document.createElement('div');
    drawn.className = 'cm-table-view';
    fillCell(drawn, text);
    const input = document.createElement('input');
    input.className = 'cm-table-input';
    input.value = text;
    input.setAttribute(
      'aria-label',
      row < 0
        ? `Column ${String(column + 1)} name`
        : `Row ${String(row + 1)}, column ${String(column + 1)}`,
    );
    input.addEventListener('input', () => {
      commit(view, wrap, (next) => setCell(next, row, column, input.value));
    });
    input.addEventListener('blur', () => {
      cell.classList.remove('editing');
    });
    input.addEventListener('keydown', (event) => {
      const rows = shown.get(wrap)?.rows.length ?? 0;
      const last = (shown.get(wrap)?.header.length ?? columns) - 1;
      const move = (toRow: number, toColumn: number): void => {
        event.preventDefault();
        if (toRow < -1) {
          leave(view, wrap, 'before');
        } else if (toRow >= rows) {
          // Past the last row: a new one
          commit(view, wrap, (next) => insertRow(next, rows), { row: rows, column: toColumn });
        } else {
          focusCell(wrap, toRow, toColumn);
        }
      };
      if (event.key === 'Tab') {
        if (event.shiftKey) {
          if (column > 0) {
            move(row, column - 1);
          } else {
            move(row - 1, last);
          }
        } else if (column < last) {
          move(row, column + 1);
        } else {
          move(row + 1, 0);
        }
      } else if (event.key === 'Enter') {
        move(row + 1, column);
      } else if (event.key === 'ArrowDown') {
        if (row + 1 >= rows) {
          event.preventDefault();
          leave(view, wrap, 'after');
        } else {
          move(row + 1, column);
        }
      } else if (event.key === 'ArrowUp') {
        move(row - 1, column);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        leave(view, wrap, 'after');
      }
    });
    cell.addEventListener('mousedown', (event) => {
      const target = event.target instanceof HTMLElement ? event.target : null;
      // A link opens with Ctrl+click, as in the text
      if (target instanceof HTMLAnchorElement && (event.ctrlKey || event.metaKey)) {
        return;
      }
      if (
        target !== null &&
        (target.closest('.cm-table-menu-button') !== null ||
          target.closest('.cm-table-resize') !== null)
      ) {
        return;
      }
      if (document.activeElement !== input) {
        event.preventDefault();
        focusCell(wrap, row, column, false);
      }
    });
    const menu = document.createElement('button');
    menu.type = 'button';
    menu.className = 'cm-table-menu-button';
    menu.textContent = '⋯';
    menu.setAttribute('aria-label', 'Table actions');
    menu.addEventListener('mousedown', (event) => {
      event.preventDefault();
      openMenu(wrap, view, menu, row, column);
    });
    cell.append(drawn, input, menu);
    if (row < 0) {
      cell.append(resizeHandle(view, wrap, cell, column));
    }
    return cell;
  };
  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  grid.header.forEach((text, column) => {
    headRow.append(cellOf(-1, column, text));
  });
  head.append(headRow);
  const body = document.createElement('tbody');
  grid.rows.forEach((cells, row) => {
    const line = document.createElement('tr');
    cells.forEach((text, column) => {
      line.append(cellOf(row, column, text));
    });
    body.append(line);
  });
  element.append(head, body);

  const addRow = document.createElement('button');
  addRow.type = 'button';
  addRow.className = 'cm-table-add cm-table-add-row';
  addRow.textContent = '+';
  addRow.setAttribute('aria-label', 'Add a row');
  addRow.addEventListener('mousedown', (event) => {
    event.preventDefault();
    const rows = shown.get(wrap)?.rows.length ?? 0;
    commit(view, wrap, (next) => insertRow(next, rows), { row: rows, column: 0 });
  });
  const addColumn = document.createElement('button');
  addColumn.type = 'button';
  addColumn.className = 'cm-table-add cm-table-add-column';
  addColumn.textContent = '+';
  addColumn.setAttribute('aria-label', 'Add a column');
  addColumn.addEventListener('mousedown', (event) => {
    event.preventDefault();
    const count = shown.get(wrap)?.header.length ?? columns;
    commit(view, wrap, (next) => insertColumn(next, count), { row: -1, column: count });
  });
  const inner = document.createElement('div');
  inner.className = 'cm-table-scroll';
  inner.append(element, addColumn);
  wrap.append(inner, addRow);
  applyWidths(wrap, grid);
}

// The edge of a column's header: dragged, the column takes that width; double-clicked, or Delete
// from the keyboard, as wide as its cells again; the arrows widen or narrow it
function resizeHandle(
  view: EditorView,
  wrap: HTMLElement,
  cell: HTMLElement,
  column: number,
): HTMLElement {
  const handle = document.createElement('div');
  handle.className = 'cm-table-resize';
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', `Width of column ${String(column + 1)}`);
  handle.title = 'Drag to change the width; double-click to fit the cells';
  const show = (width: number): void => {
    const value = `${String(width)}px`;
    cell.style.width = value;
    cell.style.minWidth = value;
    cell.style.maxWidth = value;
  };
  handle.addEventListener('mousedown', (event) => {
    event.preventDefault();
  });
  handle.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    event.stopPropagation();
    const start = event.clientX;
    const initial = Math.round(cell.getBoundingClientRect().width);
    let width = initial;
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('dragging');
    const onMove = (moved: PointerEvent): void => {
      width = Math.max(MIN_WIDTH, Math.round(initial + moved.clientX - start));
      show(width);
    };
    const onUp = (): void => {
      handle.removeEventListener('pointermove', onMove);
      handle.classList.remove('dragging');
      if (width !== initial) {
        commit(view, wrap, (grid) => setWidth(grid, column, width));
      }
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp, { once: true });
  });
  handle.addEventListener('dblclick', (event) => {
    event.preventDefault();
    commit(view, wrap, (grid) => setWidth(grid, column, null));
  });
  handle.addEventListener('keydown', (event) => {
    const width = Math.round(cell.getBoundingClientRect().width);
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      const next = width + (event.key === 'ArrowRight' ? 20 : -20);
      commit(view, wrap, (grid) => setWidth(grid, column, next));
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      commit(view, wrap, (grid) => setWidth(grid, column, null));
    }
  });
  return handle;
}

// The menu of a cell: its row, its column, the whole table
function openMenu(
  wrap: HTMLElement,
  view: EditorView,
  anchor: HTMLElement,
  row: number,
  column: number,
): void {
  document.querySelector('.cm-table-menu')?.remove();
  const rows = shown.get(wrap)?.rows.length ?? 0;
  const columns = shown.get(wrap)?.header.length ?? 1;
  const items: (MenuItem | null)[] = [
    ...(row >= 0
      ? [
          {
            label: 'Insert row above',
            run: () => {
              commit(view, wrap, (grid) => insertRow(grid, row), { row, column });
            },
          },
        ]
      : []),
    {
      label: 'Insert row below',
      run: () => {
        commit(view, wrap, (grid) => insertRow(grid, row + 1), { row: row + 1, column });
      },
    },
    ...(row >= 0
      ? [
          ...(row > 0
            ? [
                {
                  label: 'Move row up',
                  run: () => {
                    commit(view, wrap, (grid) => moveRow(grid, row, -1), { row: row - 1, column });
                  },
                },
              ]
            : []),
          ...(row < rows - 1
            ? [
                {
                  label: 'Move row down',
                  run: () => {
                    commit(view, wrap, (grid) => moveRow(grid, row, 1), { row: row + 1, column });
                  },
                },
              ]
            : []),
          {
            label: 'Delete row',
            run: () => {
              commit(view, wrap, (grid) => deleteRow(grid, row));
            },
          },
        ]
      : []),
    null,
    {
      label: 'Insert column left',
      run: () => {
        commit(view, wrap, (grid) => insertColumn(grid, column), { row: -1, column });
      },
    },
    {
      label: 'Insert column right',
      run: () => {
        commit(view, wrap, (grid) => insertColumn(grid, column + 1), {
          row: -1,
          column: column + 1,
        });
      },
    },
    ...(column > 0
      ? [
          {
            label: 'Move column left',
            run: () => {
              commit(view, wrap, (grid) => moveColumn(grid, column, -1), {
                row,
                column: column - 1,
              });
            },
          },
        ]
      : []),
    ...(column < columns - 1
      ? [
          {
            label: 'Move column right',
            run: () => {
              commit(view, wrap, (grid) => moveColumn(grid, column, 1), {
                row,
                column: column + 1,
              });
            },
          },
        ]
      : []),
    {
      label: 'Sort A → Z',
      run: () => {
        commit(view, wrap, (grid) => sortRows(grid, column, false));
      },
    },
    {
      label: 'Sort Z → A',
      run: () => {
        commit(view, wrap, (grid) => sortRows(grid, column, true));
      },
    },
    ...(['left', 'center', 'right'] as const).map((align) => ({
      label: `Align ${align}`,
      run: () => {
        commit(view, wrap, (grid) =>
          setAlign(grid, column, grid.align[column] === align ? null : align),
        );
      },
    })),
    ...(columns > 1
      ? [
          {
            label: 'Delete column',
            run: () => {
              commit(view, wrap, (grid) => deleteColumn(grid, column));
            },
          },
        ]
      : []),
    null,
    {
      label: 'Edit as Markdown',
      run: () => {
        const table = current(view, wrap);
        if (table !== undefined) {
          view.focus();
          view.dispatch({
            effects: editTableAsMarkdown.of(table.from),
            selection: { anchor: table.from },
          });
        }
      },
    },
    {
      label: 'Delete table',
      run: () => {
        const table = current(view, wrap);
        if (table !== undefined) {
          const to = table.to < view.state.doc.length ? table.to + 1 : table.to;
          view.focus();
          view.dispatch({ changes: { from: table.from, to }, selection: { anchor: table.from } });
        }
      },
    },
  ];
  const menu = document.createElement('div');
  menu.className = 'cm-table-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Table actions');
  for (const item of items) {
    if (item === null) {
      const rule = document.createElement('div');
      rule.className = 'cm-table-menu-rule';
      menu.append(rule);
      continue;
    }
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = item.label;
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      close();
      item.run();
    });
    menu.append(button);
  }
  // Over the page, not in the editor, which would cut it off
  const box = anchor.getBoundingClientRect();
  menu.style.top = `${String(box.bottom + 4)}px`;
  menu.style.left = `${String(Math.max(8, box.right - 200))}px`;
  const onPointerDown = (event: PointerEvent): void => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) {
      close();
    }
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape') {
      close();
    }
  };
  function close(): void {
    menu.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
    document.removeEventListener('keydown', onKey, true);
  }
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('keydown', onKey, true);
  document.body.append(menu);
  // Kept within the window
  const height = menu.getBoundingClientRect().height;
  if (box.bottom + 4 + height > window.innerHeight - 8) {
    menu.style.top = `${String(Math.max(8, box.top - height - 4))}px`;
  }
}

function decorations(state: EditorState): DecorationSet {
  const ranges: Range<Decoration>[] = [];
  const raw = state.field(rawTable, false) ?? null;
  for (const table of tablesOf(state)) {
    if (table.from !== raw) {
      ranges.push(
        Decoration.replace({ widget: new GridWidget(table), block: true }).range(
          table.from,
          table.to,
        ),
      );
    }
  }
  return Decoration.set(ranges);
}

const tableField = StateField.define<DecorationSet>({
  create: decorations,
  update(value, transaction: Transaction) {
    return transaction.docChanged ||
      transaction.effects.some((effect) => effect.is(editTableAsMarkdown)) ||
      transaction.startState.field(rawTable, false) !== transaction.state.field(rawTable, false) ||
      syntaxTree(transaction.startState) !== syntaxTree(transaction.state)
      ? decorations(transaction.state)
      : value;
  },
  provide: (field) => EditorView.decorations.from(field),
});

/**
 * markdownTables
 *
 * Args:    none
 * Returns: the extension drawing the tables as grids, a table shown as written becoming a grid
 *          again when the editor loses the focus
 * Purpose: tables edited as grids, as in Notion
 */
export function markdownTables(): Extension {
  return [
    rawTable,
    // Out of the editor, a table shown as written is a grid again
    EditorView.focusChangeEffect.of((_state, focusing) =>
      focusing ? null : editTableAsMarkdown.of(-1),
    ),
    tableField,
  ];
}
