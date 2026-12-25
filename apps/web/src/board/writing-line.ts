// The line written on the empty board (docs/specs/one-simple-app.md, items 9 to 12): a click with nothing
// chosen opens it, what is typed says what it becomes (writing.ts), Tab goes on with the next object on the
// right, linked, Enter with another below, Escape ends. It is a field over the canvas, in the shape of the
// object to come; the object is made when the line is left, in one step of the history, so that a line left
// empty leaves nothing. Its code comes once the board is shown, outside the first script. It is placed again
// when the view changes and a line is open: nothing runs at a frame nor at a move of the pointer.
import { SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import {
  isDatabaseBlock,
  SHAPE_FRAME,
  SHAPE_STROKE,
  SHAPE_TABLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import type { Level } from '@applied/contracts/database';
import type { BoardDatabase } from '../database/board-database.js';
import { PATHS } from '../ui/shell/dock-icons.js';
import { isArrowKey } from './arrows.js';
import type { EditChange } from './board-editor.js';
import type { BlockDesk } from './blocks.js';
import { readClipboard } from './clipboard.js';
import { boardToScreen, type Point, type View, type Viewport } from './camera.js';
import { SQUARES_MIN_SCALE } from './levels.js';
import { COLOR_ROW, FILL_ROW, boardPaints } from './palette-glsl.js';
import { databaseCode } from './plot-code.js';
import { connectArrow } from './quick-connect.js';
import type { Rect } from './rect.js';
import { DRAG_THRESHOLD_PX, type PointerInput, type Selection } from './selection.js';
import { textSizeOf, type Measure } from './text-layout.js';
import {
  followable,
  guessed,
  OFFERED,
  pastedLines,
  placeFor,
  writtenBrick,
  type Box,
  type Origin,
  type WritingPage,
  type Written,
} from './writing.js';
import './writing-line.css';

/**
 * WritingHost
 *
 * Usage:  what the line needs of the board: the element it is shown in, the view, the kind of page written
 * on (undefined where one does not write: a variables page, a version read only), what is selected and
 * held, one step of the history applied, a reference for what is made, the route of the arrows, the font's
 * widths, the page's tables once their code is there, objects chosen, the keyboard given back, a word said.
 */
export interface WritingHost {
  element: HTMLElement;
  view: () => View;
  viewport: () => Viewport;
  setView: (view: View) => void;
  page: () => WritingPage | undefined;
  selection: Pick<
    Selection,
    'selected' | 'editing' | 'hovered' | 'alone' | 'meeting' | 'selectOnly'
  >;
  fieldsOf: (key: string) => BrickFields | undefined;
  keyNow: (key: string) => string;
  apply: (changes: EditChange[]) => void;
  ref: () => string;
  route: () => number;
  measure: () => Measure | undefined;
  tables: () => BoardDatabase | undefined;
  blocks: Pick<BlockDesk, 'prepare' | 'readTitle'>;
  select: (keys: string[]) => void;
  focus: () => void;
  notice: (message: string) => void;
}

// An object made, or chosen, that the next is linked to: its key, unknown until its table is made
interface Made {
  key: string | undefined;
  box: Box;
}

// The line open: where it is from, what a few words are, what was chosen in place of the guess, the look it
// takes, what it is linked to, what is typed, and a table's name once written, with its columns so far
interface Line {
  origin: Origin;
  base: Written | undefined;
  chosen?: Written;
  look?: BrickFields | undefined;
  link?: Made | undefined;
  text: string;
  name?: string;
  columns: string[];
}

const NAMES: Readonly<Record<Written, string>> = {
  box: 'Box',
  text: 'Text',
  note: 'Note',
  value: 'Value',
  table: 'Table',
};
const ICONS: Readonly<Record<Written, string>> = {
  box: PATHS.rectangle,
  text: PATHS.text,
  note: PATHS.note,
  value: 'M5 9h14M5 15h14',
  table: 'M4 5h16v14H4zM4 10h16M10 10v9',
};

// A text's field is at least this wide, in board units, and a table's row this high
const TEXT_WIDTH = 208;
const ROW_HEIGHT = 28;
const HEAD_HEIGHT = 36;

// The line is never shown smaller than this, so that what is typed is read at any zoom
const LEAST_SCALE = 0.6;

// What is kept clear around the line, in CSS pixels: the row under it and the dock at the foot
const EDGE_PX = 40;
const FOOT_PX = 150;

const KEY_A = { key: 'a', code: 'KeyA', ctrlKey: true };

const NO_ROOM = 'There is no room to write here.';
const NOT_KEPT = 'The table was not kept.';

const boxOf = ({ x, y, width, height }: Box): Box => ({ x, y, width, height });

const meets = (box: Box, rect: Rect): boolean =>
  box.x <= rect.maxX &&
  box.x + box.width >= rect.minX &&
  box.y <= rect.maxY &&
  box.y + box.height >= rect.minY;

/**
 * WritingLine
 *
 * Usage:  made once by the engine. press() and release() are told of the left button when the selection has
 *         it; next() of Tab, paste() of a text pasted on the board; place() of a change of the view; end()
 *         before the page changes.
 */
export class WritingLine {
  /** Where the board pastes what a line gives it: the point it was opened at, as the pointer is over the
   * field and no longer over the board. */
  at: Point | undefined;
  private line: Line | undefined;
  private shown: { root: HTMLElement; kinds: HTMLElement; field: HTMLInputElement } | undefined;
  // The box of the line as it is shown, in board units
  private box: Box = { x: 0, y: 0, width: 0, height: 0 };
  // The width of the row under it, measured when it changes, not at each move of the view
  private kindsWidth = 0;
  // Where a press that may open a line was
  private pressed: Point | undefined;
  // Whether the press under way took the keyboard from a line, which it left
  private left = false;

  constructor(private readonly host: WritingHost) {}

  /** The left button pressed on the board, before the selection hears of it. */
  press(input: PointerInput): void {
    const { selection } = this.host;
    const free = selection.selected.size === 0 && selection.editing === undefined;
    this.pressed =
      (free || this.left) &&
      !input.shift &&
      input.ctrl !== true &&
      input.scale >= SQUARES_MIN_SCALE &&
      this.writes()
        ? input.screen
        : undefined;
  }

  /** The button let go, once the selection took it: a click where nothing is opens a line there. */
  release({ screen, board }: PointerInput): void {
    const from = this.pressed;
    this.pressed = undefined;
    const { selection } = this.host;

    if (
      from &&
      Math.hypot(screen.x - from.x, screen.y - from.y) <= DRAG_THRESHOLD_PX &&
      selection.selected.size === 0 &&
      selection.hovered === undefined &&
      this.boxesIn({ minX: board.x, minY: board.y, maxX: board.x, maxY: board.y }).length === 0
    ) {
      this.open({ origin: { way: 'here', x: board.x, y: board.y }, base: undefined });
    }
  }

  /** Tab on an object chosen alone: whether a line opened on its right, linked to it. */
  next(): boolean {
    const key = this.host.selection.alone;
    const fields = key === undefined || isArrowKey(key) ? undefined : this.host.fieldsOf(key);
    const page = this.writes();

    if (key === undefined || !fields || !page || !followable(fields)) {
      return false;
    }

    const table = fields.shape === SHAPE_TABLE && page === 'database';
    const own = isDatabaseBlock(fields.shape) || page === 'database';
    this.host.selection.selectOnly([]);
    this.open({
      origin: { way: 'right', box: boxOf(fields) },
      base: own ? undefined : fields.shape === SHAPE_TEXT ? 'text' : 'box',
      // A note is not what comes after it
      look:
        own || writtenBrick('note', '', undefined, undefined).shape === fields.shape
          ? undefined
          : fields,
      link: table || !own ? { key, box: boxOf(fields) } : undefined,
    });
    return true;
  }

  /**
   * paste
   *
   * Args:    text: a text pasted on the board; at: the point it goes to
   * Returns: whether it was several lines, each made an object, in a column, chosen: one step of the history
   */
  paste(text: string, at: Point): boolean {
    const lines = this.writes() ? pastedLines(text) : undefined;

    if (!lines) {
      return false;
    }

    this.host.select(this.many(lines, { way: 'here', ...at }, undefined));
    return true;
  }

  /** The view changed: the line follows it. */
  place(): void {
    const { line, shown } = this;

    if (!line || !shown) {
      return;
    }

    const view = this.host.view();
    const scale = Math.max(view.scale, LEAST_SCALE);
    const { x, y } = boardToScreen(view, this.host.viewport(), this.box);
    shown.root.style.transform = `translate(${String(x)}px, ${String(y)}px) scale(${String(scale)})`;
    // The row under it stays whole at the board's right edge
    const left = Math.max(Math.min(x, this.host.viewport().width - this.kindsWidth - 8), 8);
    shown.kinds.style.transform = `translate(${String(left)}px, ${String(y + this.box.height * scale + 10)}px)`;
  }

  /** What is written kept and the line closed. */
  end(): void {
    if (this.line) {
      this.keep(this.line);
      this.close();
    }
  }

  // The kind of page written on, once what it needs is there
  private writes(): WritingPage | undefined {
    const page = this.host.page();
    return page === 'database' && (!this.host.tables() || !databaseCode.now) ? undefined : page;
  }

  // The objects meeting a rectangle: one may write in a frame, and inside what a pencil goes around
  private boxesIn(rect: Rect): Box[] {
    return this.host.selection
      .meeting(rect)
      .filter(({ shape }) => shape !== SHAPE_FRAME && shape !== SHAPE_STROKE);
  }

  private get level(): Level {
    return this.host.tables()?.model.level ?? 'all';
  }

  private kindOf({ name, chosen, text, base }: Line): Written {
    return name !== undefined
      ? 'table'
      : (chosen ?? guessed(text, this.host.page() ?? 'whiteboard', base));
  }

  private open(line: Pick<Line, 'origin' | 'base' | 'look' | 'link'>): void {
    this.close();
    const root = document.createElement('div');
    const kinds = document.createElement('div');
    const field = document.createElement('input');
    root.className = 'writing-line';
    kinds.className = 'writing-kinds';
    kinds.setAttribute('role', 'group');
    kinds.setAttribute('aria-label', 'What it becomes');
    field.type = 'text';
    field.spellcheck = false;
    field.autocomplete = 'off';
    this.line = { ...line, text: '', columns: [] };
    this.shown = { root, kinds, field };

    field.addEventListener('input', () => {
      if (this.line) {
        this.line.text = field.value;
        this.draw();
        this.see();
      }
    });
    field.addEventListener('keydown', (event) => {
      this.key(event);
    });
    field.addEventListener('paste', (event) => {
      this.pasteIn(event);
    });
    field.addEventListener('blur', () => {
      // Another window in front: the line is still being written
      if (this.shown?.field !== field || !document.hasFocus()) {
        return;
      }

      this.end();
      this.left = true;
      setTimeout(() => {
        this.left = false;
      });
    });
    // The keyboard stays in the field
    kinds.addEventListener('pointerdown', (event) => {
      event.preventDefault();
    });
    kinds.addEventListener('mousedown', (event) => {
      event.preventDefault();
    });
    this.host.element.append(root, kinds);
    this.draw();

    // One opened by a click is where the person looks: the view moves only once something is typed, so that a
    // line left empty leaves nothing, not even a view moved
    if (line.origin.way !== 'here') {
      this.see();
    }

    field.focus({ preventScroll: true });
  }

  private close(): void {
    const { shown } = this;
    this.line = undefined;
    // Forgotten first: the field tells of its leaving as it goes
    this.shown = undefined;
    shown?.root.remove();
    shown?.kinds.remove();
  }

  // The line as the object it will be, and its place found again when its size changes
  private draw(): void {
    const { line, shown } = this;

    if (!line || !shown) {
      return;
    }

    const { root, kinds, field } = shown;
    const kind = this.kindOf(line);
    const brick =
      kind === 'table' ? undefined : writtenBrick(kind, '', line.look, this.host.measure());
    const size = brick
      ? { width: kind === 'text' ? TEXT_WIDTH : brick.width, height: brick.height }
      : this.tableSize(line);

    if (
      size.width !== this.box.width ||
      size.height !== this.box.height ||
      root.dataset['kind'] === undefined
    ) {
      this.box = { ...placeFor(line.origin, size, !brick, (rect) => this.boxesIn(rect)), ...size };
      root.style.width = `${String(size.width)}px`;
      root.style.height = `${String(size.height)}px`;
    }

    if (root.dataset['kind'] !== kind || line.name !== undefined || !field.isConnected) {
      root.dataset['kind'] = kind;
      root.style.fontSize = brick ? `${String(textSizeOf(brick.textSize))}px` : '';
      root.style.background = brick && kind !== 'text' ? boardPaints.css(FILL_ROW, brick.fill) : '';
      root.style.borderColor =
        brick && brick.border !== 0 ? boardPaints.css(COLOR_ROW, brick.color) : '';
      this.fill(line, root, field, kind);
      this.offer(line, kinds, kind);
    }

    this.place();
  }

  // The line's field, in a table's row when it is one
  private fill(line: Line, root: HTMLElement, field: HTMLInputElement, kind: Written): void {
    field.setAttribute('aria-label', line.name === undefined ? 'Write' : 'Column');
    field.placeholder = line.name === undefined ? '' : 'A column';

    if (kind !== 'table') {
      if (field.parentElement !== root) {
        this.moveField(field, root, []);
      }

      return;
    }

    const row = (className: string, ...held: (string | Node)[]): HTMLElement => {
      const made = document.createElement('div');
      made.className = className;
      made.append(...held);
      return made;
    };

    if (line.name === undefined) {
      const head = row('writing-line-name');
      this.moveField(field, head, [head]);
      return;
    }

    const last = row('writing-line-column');
    const written = databaseCode.now?.writtenTable(line.name, line.columns).columns ?? [];
    this.moveField(field, last, [
      row('writing-line-name', line.name),
      ...(line.columns.length === 0 ? [] : written).map(({ name, type }) => {
        const said = document.createElement('span');
        said.className = 'writing-line-type';
        said.textContent = type;
        return row('writing-line-column', name, said);
      }),
      last,
    ]);
  }

  // The field put elsewhere in the line: it keeps the keyboard, its caret and what is typed. Its leaving is
  // no end of the line
  private moveField(
    field: HTMLInputElement,
    into: HTMLElement,
    rows: readonly HTMLElement[],
  ): void {
    const { shown } = this;
    const had = document.activeElement === field;
    const caret = field.selectionStart;
    this.shown = undefined;
    shown?.root.replaceChildren(...rows);
    into.append(field);

    if (had) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(caret, caret);
    }

    this.shown = shown;
  }

  // The row that changes the guess, and what the keys do
  private offer(line: Line, kinds: HTMLElement, kind: Written): void {
    const page = this.host.page() ?? 'whiteboard';
    const offered = line.name === undefined ? OFFERED[page] : [];
    const hint = document.createElement('span');
    hint.textContent =
      line.name !== undefined
        ? 'Enter: next column. Tab: a linked table. Esc: done'
        : kind === 'table'
          ? 'Enter: its columns. Tab: a linked table. Esc: done'
          : 'Tab: next, linked. Enter: another below. Esc: done';
    kinds.replaceChildren(
      ...offered.map((one) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.tabIndex = -1;
        button.title = NAMES[one];
        button.setAttribute('aria-label', NAMES[one]);
        button.setAttribute('aria-pressed', String(one === kind));
        button.innerHTML = `<svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${ICONS[one]}"/></svg>`;
        button.addEventListener('click', () => {
          line.chosen = one;
          this.draw();
        });
        return button;
      }),
      hint,
    );
    this.kindsWidth = kinds.offsetWidth;
  }

  // The view moved, its zoom kept, by what of the line is out of it
  private see(): void {
    const view = this.host.view();
    const { width, height } = this.host.viewport();
    const scale = Math.max(view.scale, LEAST_SCALE);
    const at = boardToScreen(view, this.host.viewport(), this.box);
    const out = (from: number, size: number, room: number): number =>
      Math.min(from - EDGE_PX, Math.max(from + size * scale - room, 0));
    const dx = out(at.x, this.box.width, width - EDGE_PX);
    const dy = out(at.y, this.box.height, height - FOOT_PX);

    if (dx !== 0 || dy !== 0) {
      this.host.setView({
        ...view,
        centerX: view.centerX + dx / view.scale,
        centerY: view.centerY + dy / view.scale,
      });
    }
  }

  private key(event: KeyboardEvent): void {
    const { line } = this;

    // Nothing typed: Ctrl+A is the board's, as when no line was open
    if (line?.text === '' && line.name === undefined && event.key.toLowerCase() === 'a') {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        this.toBoard(new KeyboardEvent('keydown', { ...KEY_A, bubbles: true, cancelable: true }));
        return;
      }
    }

    if (!line || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const blank = line.text.trim() === '';

    if (event.key === 'Escape') {
      event.preventDefault();
      this.end();
      this.host.focus();
    } else if (event.key === 'Tab') {
      event.preventDefault();

      if (!event.shiftKey && (!blank || line.name !== undefined)) {
        this.go(line, 'right');
      }
    } else if (event.key === 'Enter') {
      event.preventDefault();

      if (blank) {
        this.end();
        this.host.focus();
      } else if (this.kindOf(line) !== 'table') {
        this.go(line, 'below');
      } else {
        if (line.name === undefined) {
          line.name = line.text.trim();
        } else {
          line.columns.push(line.text.trim());
        }

        this.emptied(line);
        this.see();
      }
    }
  }

  // The field emptied for a table's next column
  private emptied(line: Line): void {
    line.text = '';

    if (this.shown) {
      this.shown.field.value = '';
    }

    this.draw();
  }

  // What is written kept, and the next line opened beside it: linked to it on its right, to what it is
  // linked to itself below it
  private go(line: Line, way: 'right' | 'below'): void {
    const kind = this.kindOf(line);
    const made = this.keep(line);

    if (!made) {
      return;
    }

    const same = kind === 'box' || kind === 'text';
    this.open({
      origin: { way, box: made.box },
      base: same || kind === 'table' ? kind : undefined,
      look: same ? writtenBrick(kind, '', line.look, undefined) : undefined,
      link: way === 'right' ? made : line.link,
    });
  }

  // The object of a line made, one step of the history; undefined for an empty line, or where there is no
  // room for it
  private keep(line: Line): Made | undefined {
    const kind = this.kindOf(line);
    const text = line.text.trim();

    if (kind === 'table') {
      const name = line.name ?? text;
      const columns =
        line.name === undefined || text === '' ? line.columns : [...line.columns, text];
      return name === '' ? undefined : this.tables([{ name, columns }], line.origin, line.link)[0];
    }

    return text === ''
      ? undefined
      : this.bricks([{ kind, text }], line.origin, line.look, line.link)[0];
  }

  // Several lines, each an object, in a column: their keys
  private many(lines: readonly string[], origin: Origin, link: Made | undefined): string[] {
    const page = this.host.page() ?? 'whiteboard';
    const made =
      page === 'database'
        ? this.tables(
            lines.map((name) => ({ name, columns: [] })),
            origin,
            link,
          )
        : this.bricks(
            lines.map((text) => ({ kind: guessed(text, page), text })),
            origin,
            undefined,
            link,
          );
    return made.flatMap(({ key }) => (key === undefined ? [] : [key]));
  }

  // The bricks of these lines, one below the other, and their arrows from what they are linked to
  private bricks(
    lines: readonly { kind: Written; text: string }[],
    origin: Origin,
    look: BrickFields | undefined,
    link: Made | undefined,
  ): Made[] {
    const { host } = this;
    const changes: EditChange[] = [];
    const made: Made[] = [];
    let next = origin;
    const formulas: [string, string][] = [];
    const from = link?.key === undefined ? undefined : host.keyNow(link.key);
    const linked = from === undefined ? undefined : host.fieldsOf(from);

    for (const { kind, text } of lines) {
      if (kind === 'table') {
        continue;
      }

      const brick = writtenBrick(kind, text, look, host.measure());
      const size = {
        width: kind === 'text' ? Math.max(brick.width, TEXT_WIDTH) : brick.width,
        height: brick.height,
      };
      Object.assign(brick, this.placed(next, size, false, made));
      const key = host.ref();
      changes.push({ op: 'create', ref: key, brick });

      if (from !== undefined && linked && !isDatabaseBlock(linked.shape)) {
        changes.push({
          op: 'create',
          kind: 'arrow',
          ref: `a:${host.ref()}`,
          arrow: connectArrow(from, linked, SIDE_E, key, brick, SIDE_W, host.route()),
        });
      }

      // A value whose worth is a formula is calculated, as one typed in a box
      if (kind === 'value' && brick.rich !== true) {
        formulas.push([key, text]);
      }

      made.push({ key, box: boxOf(brick) });
      next = { way: 'below', box: boxOf(brick) };
    }

    try {
      host.apply(changes);
    } catch {
      host.notice(NO_ROOM);
      return [];
    }

    for (const [key, text] of formulas) {
      void host.blocks.prepare().then(() => host.blocks.readTitle(key, text));
    }

    return made;
  }

  // The tables of these lines, the first joined to what the line is linked to
  private tables(
    lines: readonly { name: string; columns: readonly string[] }[],
    origin: Origin,
    link: Made | undefined,
  ): Made[] {
    const tables = this.host.tables();
    const code = databaseCode.now;

    if (!tables || !code) {
      return [];
    }

    const made: Made[] = [];
    let next = origin;

    for (const { name, columns } of lines) {
      const size = code.writtenSize(code.writtenTable(name, columns), this.level);
      const box = { ...this.placed(next, size, true, made), ...size };
      made.push({ key: undefined, box });
      next = { way: 'below', box };
    }

    // Made at once when the page is read; else its keys come with it
    void tables
      .edit((draft) => {
        lines.forEach(({ name, columns }, at) => {
          const one = made[at];

          if (one) {
            one.key = draft.addTable(code.writtenTable(name, columns, draft.tableNames()), one.box);
          }

          if (one?.key !== undefined && link?.key !== undefined) {
            code.joinWritten(draft, tables.keyOf(link.key), one.key);
          }
        });
        return true;
      })
      .then((kept) => {
        if (!kept) {
          this.host.notice(NOT_KEPT);
        }
      });

    return made;
  }

  // A free place, clear of what the page holds and of what is made in the same step
  private placed(
    origin: Origin,
    size: { width: number; height: number },
    level: boolean,
    made: readonly Made[],
  ): Point {
    return placeFor(origin, size, level, (rect) => [
      ...this.boxesIn(rect),
      ...made.map(({ box }) => box).filter((box) => meets(box, rect)),
    ]);
  }

  // The size of a table being written, its open row with it
  private tableSize(line: Line): { width: number; height: number } {
    const code = databaseCode.now;
    const { name = '', columns } = line;
    const size = code?.writtenSize(code.writtenTable(name, columns), this.level);
    const rows = line.name === undefined ? 0 : columns.length + 1;
    return { width: size?.width ?? TEXT_WIDTH, height: HEAD_HEIGHT + rows * ROW_HEIGHT + 2 };
  }

  // What is the board's, given to it once the line is left
  private toBoard(event: Event): void {
    const origin = this.line?.origin;
    this.end();
    this.host.focus();
    this.at = origin?.way === 'here' ? { x: origin.x, y: origin.y } : undefined;
    document.activeElement?.dispatchEvent(event);
    this.at = undefined;
  }

  // Several lines pasted in the line: each an object, or each a column of the table being written. One line
  // is the field's own
  private pasteIn(event: ClipboardEvent): void {
    const { line } = this;
    const data = event.clipboardData;
    const pasted = data?.getData('text/plain') ?? '';
    const lines = pastedLines(pasted);

    if (!line || !data) {
      return;
    }

    // Objects copied, a picture, and in a line where nothing is typed a longer text or cells: the board
    // takes them as before, where the line was opened
    if (
      data.files.length > 0 ||
      readClipboard(pasted) ||
      (!lines && line.text === '' && line.name === undefined && /[\n\t]/u.test(pasted.trim()))
    ) {
      event.preventDefault();
      event.stopPropagation();
      this.toBoard(
        new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }),
      );
      return;
    }

    if (!lines) {
      return;
    }

    event.preventDefault();

    if (line.name !== undefined) {
      line.columns.push(...(line.text.trim() === '' ? [] : [line.text.trim()]), ...lines);
      this.emptied(line);
      this.see();
      return;
    }

    // What was typed before them is the start of the first
    const [first = '', ...others] = lines;
    const { origin, link, text } = line;
    this.close();
    this.many([`${text}${first}`, ...others], origin, link);
    this.host.focus();
  }
}
