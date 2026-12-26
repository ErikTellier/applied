// The small table worked on (docs/specs/one-simple-app.md, items 21 and 22): the table chosen alone has its
// columns' edges to pull; a double click, Enter or its making opens a cell, and from there the keyboard goes
// through its cells as in a spreadsheet. The board draws the table; this lays over it the cells chosen, the one
// written, its columns' edges and the menu of its rows and columns. A cell is one step of the history.
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  SHAPE_GRID,
  textSizeCode,
  textUnits,
} from '@applied/contracts/brick';
import {
  cellText,
  columnAlign,
  type Grid,
  MAX_GRID_COLUMNS,
  MAX_GRID_ROWS,
  readGrid,
  writeGrid,
} from '@applied/contracts/grid';
import type { EditChange } from './board-editor.js';
import type { BrickFields } from '@applied/contracts/change';
import { gridFace, type GridPlaces, HEAD_FILL } from './grid-layout.js';
import {
  type CellAt,
  type CellRange,
  filled,
  gridBrick,
  inserted,
  type Line,
  rangeOf,
  readCells,
  removed,
  shifted,
  sized,
  wide,
  wideAs,
  withCells,
  writeCells,
} from './grid-edits.js';
import { boardPaints, FILL_ROW, TEXT_ROW } from './palette-glsl.js';
import { refitted, ROUGH_WIDTHS } from './refit.js';
import { type Selection, target } from './selection.js';
import { faceFamily, faceWeight } from './text-faces.js';
import { gridPlaces, lineRatio, type Measure } from './text-layout.js';
import { boardToScreen, type Point, type View, type Viewport } from './camera.js';
import './grid-desk.css';

/**
 * GridHost
 *
 * Usage:  what the engine gives: where the table is shown, its bricks and its history, one step of which
 *         begin() and end() open and close. `writes`: whether the page may be changed now; `shown`: the
 *         inspector told that other cells are chosen.
 */
export interface GridHost {
  element: HTMLElement;
  canvas: HTMLElement;
  view: () => View;
  viewport: () => Viewport;
  writes: () => boolean;
  selection: Pick<Selection, 'alone' | 'busy' | 'isLocked'>;
  fieldsOf: (key: string) => BrickFields | undefined;
  keyNow: (key: string) => string;
  apply: (changes: EditChange[]) => void;
  begin: () => void;
  end: () => void;
  undo: () => void;
  redo: () => void;
  ref: () => string;
  measure: () => Measure | undefined;
  /** Once the font is there, asked for if nothing did. */
  measured: () => Promise<unknown>;
  /** Changes that are no step of the history. */
  settle: (changes: EditChange[]) => void;
  select: (keys: string[]) => void;
  focus: () => void;
  shown: () => void;
  notice: (message: string) => void;
}

/** What the inspector shows of the cells chosen, of all of them when none is. */
export interface CellsState {
  fill: number | 'mixed';
  align: number | 'mixed';
}

// The table chosen alone, as it is now
interface Held {
  key: string;
  fields: BrickFields;
  grid: Grid;
  places: GridPlaces;
}

// The cells chosen: from the first to the last taken, the first the one written
interface Active {
  key: string;
  at: CellAt;
  to: CellAt;
  writing: boolean;
}

const REFUSED = 'The table cannot hold more.';
const ALIGNS: Readonly<Record<number, string>> = {
  [ALIGN_CENTER]: 'center',
  [ALIGN_LEFT]: 'left',
  [ALIGN_RIGHT]: 'right',
};

const element = (className: string, parent?: HTMLElement): HTMLElement => {
  const made = document.createElement('div');
  made.className = className;
  parent?.append(made);
  return made;
};

/**
 * GridDesk
 *
 * Usage:  made once by the engine. follow() of what is chosen or changed, place() of a change of the view,
 *         open() of a double click, key() of a key of the board, paste() of a text pasted on it, make() to add a
 *         table, end() before the page changes.
 */
export class GridDesk {
  private readonly root = element('grid-desk');
  private readonly edges = element('grid-edges', this.root);
  private readonly ring = element('grid-ring', this.root);
  private readonly field = document.createElement('textarea');
  private readonly heads: Record<Line, HTMLButtonElement>;
  private menu: HTMLElement | undefined;
  private active: Active | undefined;
  private held: Held | undefined;
  // A column's edge pulled: from where, and the table as it was
  private pulled: { x: number; column: number; grid: Grid } | undefined;
  // The tables made or written before the font was there, their heights to be put right once it is
  private readonly rough = new Set<string>();
  private asked = false;
  // The last height put right, not tried twice: what lays the table out may hold it to another
  private tried = '';
  // The button held over the cells
  private taking = false;

  constructor(private readonly host: GridHost) {
    const { root, field } = this;
    root.hidden = true;
    field.className = 'grid-field';
    field.spellcheck = false;
    field.rows = 1;
    field.setAttribute('aria-label', 'Cell');
    this.heads = { column: this.head('column'), row: this.head('row') };
    root.append(field, this.heads.column, this.heads.row);
    host.element.append(root);
    this.listen();
  }

  /** What is chosen, or the board, changed: the table chosen alone shown as it is now. */
  follow(): void {
    const { active } = this;
    const { alone } = this.host.selection;

    if (
      active &&
      (alone === undefined || this.host.keyNow(active.key) !== this.host.keyNow(alone))
    ) {
      this.leave();
    }

    this.mend();
    this.draw();
  }

  /** The view changed: what is laid over the table follows it. */
  place(): void {
    const { held, root } = this;

    if (!held || root.hidden) {
      return;
    }

    const view = this.host.view();
    const { x, y } = boardToScreen(view, this.host.viewport(), held.fields);
    root.style.transform = `translate(${String(x)}px, ${String(y)}px) scale(${String(view.scale)})`;
    root.style.setProperty('--px', `${String(1 / view.scale)}px`);
    root.style.setProperty('--unscale', String(1 / view.scale));
  }

  /** The cell under a point of the board opened, when the table chosen alone is there: whether it was. */
  open(point: Point): boolean {
    this.draw();
    const at = this.cellAt(point);

    if (!at) {
      return false;
    }

    this.choose(at);
    this.write();
    return true;
  }

  /** A key of the board: whether a table took it. Enter and F2 open the first cell of the table chosen. */
  key(key: string): boolean {
    if (!this.held || (key !== 'Enter' && key !== 'F2')) {
      return false;
    }

    this.choose(this.active?.at ?? { row: 0, column: 0 });
    this.write();
    return true;
  }

  /**
   * paste
   *
   * Args:    text: pasted on the board; at: the point it goes to
   * Returns: whether it was cells apart by tabs, which make a table there, chosen: one step of the history
   */
  paste(text: string, at: Point): boolean {
    return (
      this.host.writes() && text.includes('\t') && this.make(at, readCells(text)) !== undefined
    );
  }

  /** A table added about a point, its first cell opened. */
  add(at: Point): void {
    if (this.host.writes() && this.make(at) !== undefined) {
      this.choose({ row: 0, column: 0 });
      this.write();
    }
  }

  /** What is written kept, and the cells left. */
  end(): void {
    this.leave();
    this.held = undefined;
    this.root.hidden = true;
  }

  /** The board gone: what is written kept, and what is laid over it taken away. */
  destroy(): void {
    this.end();
    this.root.remove();
  }

  /** The cells chosen, by a key, 'writing' while one is; undefined for none. */
  get chosen(): string | undefined {
    const { active } = this;
    return active?.writing
      ? 'writing'
      : active &&
          `${String(active.at.row)} ${String(active.at.column)} ${String(active.to.row)} ${String(active.to.column)}`;
  }

  /** What the inspector shows of the cells; undefined unless a table is chosen alone. */
  look(): CellsState | undefined {
    const { held } = this;

    if (!held) {
      return undefined;
    }

    const { top, left, bottom, right } = this.range(held.grid);
    const fills = new Set<number>();
    const aligns = new Set<number>();

    held.grid.rows.slice(top, bottom + 1).forEach((row, r) => {
      for (const { fill } of row.slice(left, right + 1)) {
        fills.add(fill ?? (top + r === 0 ? HEAD_FILL : held.fields.fill));
      }
    });

    for (let column = left; column <= right; column += 1) {
      aligns.add(columnAlign(held.grid, column));
    }

    const one = (values: Set<number>): number | 'mixed' =>
      values.size === 1 ? (values.values().next().value ?? 0) : 'mixed';
    return { fill: one(fills), align: one(aligns) };
  }

  /** The cells chosen filled with a paint, or their columns aligned; all of them when none is. */
  set(what: 'cellFill' | 'cellAlign', value: number): void {
    this.commit();
    this.edit((grid) => {
      const range = this.range(grid);
      return what === 'cellFill'
        ? withCells(grid, range, (cell) => ({ ...cell, fill: value }))
        : {
            ...grid,
            columns: grid.columns.map((column, c) =>
              c >= range.left && c <= range.right ? { ...column, align: value } : column,
            ),
          };
    });
  }

  // The font's widths; rough ones until it is there, the table then put right
  private widths(key: string): Measure {
    const measure = this.host.measure();

    if (!measure) {
      this.rough.add(key);

      if (!this.asked) {
        this.asked = true;
        void this.host.measured().then(() => {
          // The board gone meanwhile
          if (this.root.isConnected) {
            this.held = undefined;
            this.follow();
          }
        });
      }
    }

    return measure ?? ROUGH_WIDTHS;
  }

  // The tables laid out with rough widths as tall as their rows, now that the font is there
  private mend(): void {
    if (this.rough.size === 0 || !this.host.measure() || !this.host.writes()) {
      return;
    }

    const keys = [...this.rough];
    this.rough.clear();
    keys.forEach((key) => {
      this.fit(key);
    });
  }

  // A table as tall as its rows, whatever made it, with no step of the history: whether it was not
  private fit(key: string): boolean {
    const measure = this.host.measure();
    const now = this.host.keyNow(key);
    const fields = this.host.fieldsOf(now);

    if (!measure || fields?.shape !== SHAPE_GRID) {
      return false;
    }

    const { height = fields.height } = refitted(fields, fields, measure);
    const change = `${now} ${String(fields.height)} ${String(height)}`;

    if (height === fields.height || change === this.tried) {
      this.tried = height === fields.height ? '' : change;
      return false;
    }

    this.tried = change;

    try {
      this.host.settle([{ op: 'update', id: target(now), fields: { height } }]);
    } catch {
      // Out of the board's extent: it stays as it was
      return false;
    }

    return true;
  }

  private make(at: Point, cells?: string[][]): string | undefined {
    const brick = gridBrick(cells);
    const { height = brick.height } = refitted(brick, brick, this.host.measure());
    const ref = this.host.ref();
    const x = Math.round(at.x - brick.width / 2);
    const y = Math.round(at.y - Math.min(height, brick.height) / 2);

    try {
      this.host.apply([{ op: 'create', ref, brick: { ...brick, x, y, height } }]);
    } catch {
      this.host.notice(REFUSED);
      return undefined;
    }

    this.widths(ref);
    this.host.select([ref]);
    this.draw();
    return ref;
  }

  // The table chosen alone, when it may be changed
  private read(): Held | undefined {
    const { selection } = this.host;
    const key = selection.alone;
    const fields = key === undefined || key.startsWith('a') ? undefined : this.host.fieldsOf(key);

    if (
      key === undefined ||
      fields?.shape !== SHAPE_GRID ||
      selection.busy ||
      selection.isLocked(key) ||
      !this.host.writes()
    ) {
      return undefined;
    }

    // The same table: only what moved is read again
    const was = this.held?.fields;

    if (
      this.held &&
      was?.text === fields.text &&
      was.width === fields.width &&
      was.height === fields.height &&
      was.textSize === fields.textSize &&
      was.textPx === fields.textPx &&
      was.font === fields.font &&
      was.lineHeight === fields.lineHeight
    ) {
      return { ...this.held, key, fields };
    }

    const grid = readGrid(fields.text);
    const places = gridPlaces(
      fields.text,
      textSizeCode(fields.textSize, fields.textPx),
      fields.width,
      fields.height,
      this.widths(key),
      fields.font ?? 0,
      fields.lineHeight ?? 0,
    );
    return grid && places && { key, fields, grid, places };
  }

  // What is laid over the table, as it is now
  private draw(): void {
    let held = this.read();

    // Read again only when it changed: a table made, or brought back by an undo, at another height
    if (held && held.places !== this.held?.places && this.fit(held.key)) {
      held = this.read();
    }

    this.held = held;
    this.root.hidden = !held;

    if (!held) {
      return;
    }

    const { fields, grid, places } = held;
    const { root, active, edges, ring } = this;
    root.style.width = `${String(fields.width)}px`;
    root.style.height = `${String(fields.height)}px`;
    root.classList.toggle('active', active !== undefined);
    root.classList.toggle('writing', active?.writing === true);

    // The last column's edge is the table's own handle until a cell is chosen
    const pulls = active ? grid.columns.length : grid.columns.length - 1;

    while (edges.childElementCount > pulls) {
      edges.lastElementChild?.remove();
    }

    while (edges.childElementCount < pulls) {
      element('grid-edge', edges).dataset['column'] = String(edges.childElementCount - 1);
    }

    for (const [c, edge] of [...edges.children].entries()) {
      (edge as HTMLElement).style.left = `${String(places.xs[c + 1] ?? 0)}px`;
    }

    if (active) {
      const last = { row: grid.rows.length - 1, column: grid.columns.length - 1 };
      const within = ({ row, column }: CellAt): CellAt => ({
        row: Math.min(row, last.row),
        column: Math.min(column, last.column),
      });
      active.at = within(active.at);
      active.to = within(active.to);
      const over = (node: HTMLElement, { top, left, bottom, right }: CellRange): void => {
        const [x = 0, y = 0] = [places.xs[left], places.ys[top]];
        node.style.left = `${String(x)}px`;
        node.style.top = `${String(y)}px`;
        node.style.width = `${String((places.xs[right + 1] ?? 0) - x)}px`;
        node.style.height = `${String((places.ys[bottom + 1] ?? 0) - y)}px`;
      };
      over(ring, rangeOf(active.at, active.to));
      over(this.field, rangeOf(active.at, active.at));
      this.dress(held, active.at);
      const { column, row } = this.heads;
      const range = rangeOf(active.at, active.to);
      column.style.left = `${String(((places.xs[range.left] ?? 0) + (places.xs[range.right + 1] ?? 0)) / 2)}px`;
      row.style.top = `${String(((places.ys[range.top] ?? 0) + (places.ys[range.bottom + 1] ?? 0)) / 2)}px`;
    }

    this.place();
  }

  // The field written in as the board writes the cell
  private dress({ fields, grid, places }: Held, { row, column }: CellAt): void {
    const { style } = this.field;
    const size = textUnits(textSizeCode(fields.textSize, fields.textPx));
    const face = gridFace(fields.font ?? 0, row === 0);
    const lines = Math.max(places.lines[row]?.[column]?.length ?? 0, 1);
    const ratio = lineRatio(fields.lineHeight ?? 0);
    const tall = (places.ys[row + 1] ?? 0) - (places.ys[row] ?? 0);
    const fill = grid.rows[row]?.[column]?.fill ?? (row === 0 ? HEAD_FILL : fields.fill);
    style.fontFamily = faceFamily(face);
    style.fontWeight = String(faceWeight(face));
    style.fontSize = `${String(size)}px`;
    style.lineHeight = String(ratio);
    style.paddingTop = `${String((tall - lines * size * ratio) / 2)}px`;
    style.textAlign = ALIGNS[columnAlign(grid, column)] ?? 'left';
    style.color = boardPaints.css(TEXT_ROW, fields.color);
    style.background = boardPaints.css(FILL_ROW, fill);
  }

  private range(grid: Grid): CellRange {
    return this.active
      ? rangeOf(this.active.at, this.active.to)
      : { top: 0, left: 0, bottom: grid.rows.length - 1, right: grid.columns.length - 1 };
  }

  private cellAt({ x, y }: Point): CellAt | undefined {
    const { held } = this;

    if (!held) {
      return undefined;
    }

    const { fields, places } = held;
    const at = (edges: readonly number[], from: number): number =>
      edges.findIndex((edge, i) => from >= edge && from < (edges[i + 1] ?? edge));
    const row = at(places.ys, y - fields.y);
    const column = at(places.xs, x - fields.x);
    return row < 0 || column < 0 ? undefined : { row, column };
  }

  // The cell under the pointer, the nearest when it left the table
  private under(event: MouseEvent): CellAt {
    const { fields } = this.held ?? { fields: { x: 0, y: 0, width: 1, height: 1 } };
    const box = this.root.getBoundingClientRect();
    const { scale } = this.host.view();
    const near = (from: number, side: number): number => Math.min(Math.max(from, 0), side - 0.01);
    return (
      this.cellAt({
        x: fields.x + near((event.clientX - box.left) / scale, fields.width),
        y: fields.y + near((event.clientY - box.top) / scale, fields.height),
      }) ?? { row: 0, column: 0 }
    );
  }

  // A cell chosen, or the cells from the one chosen to it
  private choose(at: CellAt, further = false): void {
    const { held } = this;

    if (!held) {
      return;
    }

    this.commit();
    const from = this.active?.at ?? at;
    this.active = { key: held.key, at: further ? from : at, to: at, writing: false };
    this.field.value = '';
    this.draw();
    this.see();
    this.field.focus({ preventScroll: true });
    this.host.shown();
  }

  // The view moved to the cell chosen, when it is out of it
  private see(): void {
    this.ring.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // The cell chosen opened, with its words, or with those typed over it
  private write(typed?: string): void {
    const { active, held } = this;

    if (!active || !held) {
      return;
    }

    active.to = active.at;
    active.writing = true;
    // The cell, from its opening to its closing: one step of the history
    this.host.begin();

    if (typed === undefined) {
      this.field.value = held.grid.rows[active.at.row]?.[active.at.column]?.text ?? '';
      this.field.setSelectionRange(this.field.value.length, this.field.value.length);
    } else {
      this.say(typed);
    }

    this.draw();
  }

  private say(text: string): void {
    const { active } = this;

    if (active) {
      const range = rangeOf(active.at, active.at);
      this.edit((grid) => withCells(grid, range, (cell) => ({ ...cell, text: cellText(text) })));
    }
  }

  // What is written kept, its cell still chosen
  private commit(): void {
    if (this.active?.writing) {
      this.active.writing = false;
      this.field.value = '';
      this.host.end();
      this.draw();
    }
  }

  private leave(): void {
    this.commit();
    this.closeMenu();
    this.active = undefined;
    this.taking = false;
  }

  // The table changed, its brick as tall as its rows; as wide as its columns when they changed
  private edit(change: (grid: Grid) => Grid, columns = false): boolean {
    const held = this.read();

    if (!held) {
      return false;
    }

    const { key, fields } = held;
    const was = columns ? wideAs(held.grid, fields.width) : held.grid;
    const next = change(was);

    if (next === was) {
      return false;
    }

    const text = writeGrid(next);
    const width = columns ? wide(next) : fields.width;
    const { height = fields.height } = refitted(
      fields,
      { ...fields, text, width },
      this.host.measure(),
    );

    if (text === fields.text && width === fields.width && height === fields.height) {
      return true;
    }

    try {
      this.host.apply([
        { op: 'update', id: target(this.host.keyNow(key)), fields: { text, width, height } },
      ]);
    } catch {
      this.host.notice(REFUSED);
      return false;
    }

    this.draw();
    return true;
  }

  // The next cell, or the one before, row after row; past the last, a row more
  private step(by: 1 | -1): void {
    const { active, held } = this;

    if (!active || !held) {
      return;
    }

    const { columns, rows } = held.grid;
    const place = active.at.row * columns.length + active.at.column + by;

    if (place < 0) {
      return;
    }

    if (
      place >= rows.length * columns.length &&
      !this.edit((grid) => inserted(grid, 'row', grid.rows.length))
    ) {
      this.host.notice(REFUSED);
      return;
    }

    this.choose({ row: Math.floor(place / columns.length), column: place % columns.length });
  }

  private move(down: number, across: number, further: boolean): void {
    const { active, held } = this;

    if (!active || !held) {
      return;
    }

    const from = further ? active.to : active.at;
    const kept = (at: number, count: number): number => Math.min(Math.max(at, 0), count - 1);
    this.choose(
      {
        row: kept(from.row + down, held.grid.rows.length),
        column: kept(from.column + across, held.grid.columns.length),
      },
      further,
    );
  }

  private clear(): void {
    this.edit((grid) => withCells(grid, this.range(grid), (cell) => ({ ...cell, text: '' })));
  }

  private listen(): void {
    const { field, root, edges } = this;

    field.addEventListener('input', () => {
      if (!this.active) {
        return;
      }

      if (this.active.writing) {
        this.say(field.value);
      } else {
        this.write(field.value);
      }
    });
    field.addEventListener('keydown', (event) => {
      if (!event.isComposing && this.pressed(event)) {
        event.preventDefault();
        event.stopPropagation();
      }
    });
    field.addEventListener('blur', () => {
      // Another window in front: the cell is still being written
      if (document.hasFocus()) {
        this.commit();
      }
    });

    for (const kind of ['copy', 'cut'] as const) {
      field.addEventListener(kind, (event) => {
        if (this.active && !this.active.writing && this.held) {
          event.preventDefault();
          const { grid } = this.held;
          event.clipboardData?.setData('text/plain', writeCells(grid, this.range(grid)));

          if (kind === 'cut') {
            this.clear();
          }
        }
      });
    }

    field.addEventListener('paste', (event) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';

      // A few words go among those written
      if (!this.active || (this.active.writing && !/[\t\r\n]/u.test(text))) {
        return;
      }

      event.preventDefault();
      this.fill(readCells(text));
    });

    root.addEventListener('pointerdown', (event) => {
      if (event.target === field && this.active?.writing) {
        return;
      }

      // The keyboard stays in the field
      event.preventDefault();
      event.stopPropagation();
      this.closeMenu();
      const column = (event.target as HTMLElement).dataset['column'];

      if (column !== undefined && event.button === 0) {
        this.pull(event, Number(column));
      } else if (this.active && event.button === 0 && !isHead(event.target)) {
        this.choose(this.under(event), event.shiftKey);
        this.taking = true;
        root.setPointerCapture(event.pointerId);
      }
    });
    root.addEventListener('pointermove', (event) => {
      if (this.pulled) {
        this.pull(event, this.pulled.column);
      } else if (this.taking && this.active) {
        const to = this.under(event);

        if (to.row !== this.active.to.row || to.column !== this.active.to.column) {
          this.choose(to, true);
        }
      }
    });

    for (const over of ['pointerup', 'pointercancel']) {
      root.addEventListener(over, () => {
        this.taking = false;

        if (this.pulled) {
          this.pulled = undefined;
          this.host.end();
        }
      });
    }

    root.addEventListener('dblclick', (event) => {
      if (this.active && !this.active.writing && !isHead(event.target)) {
        this.choose(this.under(event));
        this.write();
      }
    });
    root.addEventListener('contextmenu', (event) => {
      if (!this.active || (event.target === field && this.active.writing)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      const at = this.under(event);
      const { top, left, bottom, right } = rangeOf(this.active.at, this.active.to);

      if (at.row < top || at.row > bottom || at.column < left || at.column > right) {
        this.choose(at);
      }

      this.openMenu(['row', 'column'], { x: event.clientX, y: event.clientY });
    });
    // The view is scrolled and zoomed over a table as beside it
    root.addEventListener(
      'wheel',
      (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.host.canvas.dispatchEvent(new WheelEvent('wheel', event));
      },
      { passive: false },
    );
    edges.addEventListener('dblclick', (event) => {
      event.stopPropagation();
    });
  }

  // A key of the field: whether it was one of the table's
  private pressed(event: KeyboardEvent): boolean {
    const { active } = this;

    if (!active) {
      return false;
    }

    const ctrl = event.ctrlKey || event.metaKey;

    switch (event.key) {
      case 'Tab':
        this.commit();
        this.step(event.shiftKey ? -1 : 1);
        return true;
      case 'Enter':
        this.commit();
        this.move(1, 0, false);
        return true;
      case 'Escape':
        if (active.writing) {
          this.commit();
        } else {
          this.leave();
          this.draw();
          this.host.focus();
          this.host.shown();
        }

        return true;
    }

    if (active.writing) {
      return false;
    }

    if (ctrl) {
      switch (event.key.toLowerCase()) {
        case 'a':
          this.active = {
            ...active,
            at: { row: 0, column: 0 },
            to: { row: MAX_GRID_ROWS, column: MAX_GRID_COLUMNS },
          };
          this.draw();
          this.host.shown();
          return true;
        case 'z':
          (event.shiftKey ? this.host.redo : this.host.undo)();
          return true;
        case 'y':
          this.host.redo();
          return true;
        default:
          return false;
      }
    }

    switch (event.key) {
      case 'ArrowUp':
        this.move(-1, 0, event.shiftKey);
        return true;
      case 'ArrowDown':
        this.move(1, 0, event.shiftKey);
        return true;
      case 'ArrowLeft':
        this.move(0, -1, event.shiftKey);
        return true;
      case 'ArrowRight':
        this.move(0, 1, event.shiftKey);
        return true;
      case 'F2':
        this.write();
        return true;
      case 'Delete':
      case 'Backspace':
        this.clear();
        return true;
      default:
        return false;
    }
  }

  // The cells pasted from the first chosen on
  private fill(cells: string[][]): void {
    this.commit();
    const { active } = this;

    if (!active) {
      return;
    }

    const { top, left } = rangeOf(active.at, active.to);

    if (this.edit((grid) => filled(grid, { row: top, column: left }, cells), true)) {
      active.at = { row: top, column: left };
      active.to = {
        row: top + cells.length - 1,
        column: left + Math.max(...cells.map((row) => row.length)) - 1,
      };
      this.draw();
      this.host.shown();
    }
  }

  // A column's edge pulled to where the pointer is
  private pull(event: PointerEvent, column: number): void {
    const { held } = this;

    if (!held) {
      return;
    }

    if (!this.pulled) {
      this.commit();
      this.pulled = { x: event.clientX, column, grid: wideAs(held.grid, held.fields.width) };
      this.root.setPointerCapture(event.pointerId);
      this.host.begin();
      return;
    }

    const by = (event.clientX - this.pulled.x) / this.host.view().scale;
    const { grid } = this.pulled;
    this.edit(
      () => ({
        ...grid,
        columns: grid.columns.map((one, c) => (c === column ? sized(one, one.width + by) : one)),
      }),
      true,
    );
  }

  // The button over the columns chosen, or beside the rows
  private head(line: Line): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.tabIndex = -1;
    button.className = `grid-head grid-head-${line}`;
    button.title = line === 'row' ? 'Row' : 'Column';
    button.setAttribute('aria-label', button.title);
    button.setAttribute('aria-haspopup', 'menu');
    button.addEventListener('click', () => {
      const box = button.getBoundingClientRect();
      this.openMenu([line], { x: box.left, y: box.bottom + 4 });
    });
    return button;
  }

  private openMenu(lines: readonly Line[], at: Point): void {
    const { active, held } = this;
    this.commit();
    this.closeMenu();

    if (!active || !held) {
      return;
    }

    const range = rangeOf(active.at, active.to);
    const menu = element('grid-menu');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Table');

    for (const line of lines) {
      const row = line === 'row';
      const [from, to] = row ? [range.top, range.bottom] : [range.left, range.right];
      const count = row ? held.grid.rows.length : held.grid.columns.length;
      const full = count >= (row ? MAX_GRID_ROWS : MAX_GRID_COLUMNS);
      const at = (place: number): CellAt =>
        row ? { row: place, column: active.at.column } : { row: active.at.row, column: place };
      const item = (
        label: string,
        able: boolean,
        change: (grid: Grid) => Grid,
        then: number,
      ): void => {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('role', 'menuitem');
        button.textContent = label;
        button.disabled = !able;
        button.addEventListener('click', () => {
          this.closeMenu();

          if (this.edit(change, !row)) {
            this.choose(at(then));
          }
        });
        menu.append(button);
      };
      const one = from === to;
      item(
        row ? 'Insert a row above' : 'Insert a column before',
        !full,
        (grid) => inserted(grid, line, from),
        from,
      );
      item(
        row ? 'Insert a row below' : 'Insert a column after',
        !full,
        (grid) => inserted(grid, line, to + 1),
        to + 1,
      );
      item(
        row ? 'Move the row up' : 'Move the column left',
        one && from > 0,
        (grid) => shifted(grid, line, from, from - 1),
        from - 1,
      );
      item(
        row ? 'Move the row down' : 'Move the column right',
        one && to < count - 1,
        (grid) => shifted(grid, line, from, from + 1),
        from + 1,
      );
      item(
        `Delete the ${line}${one ? '' : 's'}`,
        to - from + 1 < count,
        (grid) => removed(grid, line, from, to),
        Math.min(from, count - (to - from + 1) - 1),
      );
    }

    menu.addEventListener('keydown', (event) => {
      const items = [...menu.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
      const now = items.indexOf(document.activeElement as HTMLButtonElement);

      if (event.key === 'Escape' || event.key === 'Tab') {
        this.closeMenu();
        this.field.focus({ preventScroll: true });
      } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        const by = event.key === 'ArrowDown' ? 1 : items.length - 1;
        items[(now + by) % items.length]?.focus();
      } else {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
    });
    document.body.append(menu);
    const { width, height } = menu.getBoundingClientRect();
    menu.style.left = `${String(Math.max(Math.min(at.x, window.innerWidth - width - 8), 8))}px`;
    menu.style.top = `${String(Math.max(Math.min(at.y, window.innerHeight - height - 8), 8))}px`;
    this.menu = menu;
    window.addEventListener('pointerdown', this.pressedOutside, true);
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus();
  }

  private readonly pressedOutside = (event: PointerEvent): void => {
    if (!(event.target instanceof Node && this.menu?.contains(event.target))) {
      this.closeMenu();
    }
  };

  private closeMenu(): void {
    window.removeEventListener('pointerdown', this.pressedOutside, true);
    this.menu?.remove();
    this.menu = undefined;
  }
}

const isHead = (target: EventTarget | null): boolean =>
  target instanceof Element && target.closest('.grid-head') !== null;
