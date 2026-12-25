// The hand on a database page (docs/specs/database-diagram.md, items 4 to 7 and 11): which column is
// selected, which text is being written, what a drag is about to make, and what the keys do then. The
// board's engine offers it each press, move, key and double click first, and goes on with its own when
// it answers false: a table is still dragged, copied and deleted whole by the board's selection. What it
// shows is drawn by layer.tsx, what it changes goes through the database's edits, one step of the
// history each; where things are and what a drag comes to are pure (fields.ts, gestures.ts).
import {
  nextTint,
  type GroupDef,
  type Level,
  type PageDef,
  type RelationDef,
  type TableDef,
  type TypeDef,
  type ViewDef,
} from '@applied/contracts/database';
import { partAt } from '@applied/contracts/database-layout';
import { isArrowKey } from '../../board/arrows.js';
import type { KeyInput } from '../../board/board-controls.js';
import type { BoardEditor } from '../../board/board-editor.js';
import { boardToScreen, type Point, type View, type Viewport } from '../../board/camera.js';
import { DRAG_THRESHOLD_PX, type PointerInput, type Selection } from '../../board/selection.js';
import type { ShellStore, Tool } from '../../board/shell-store.js';
import type { PageMark } from '../../api/database.js';
import type { BoardDatabase } from '../board-database.js';
import type { DatabaseDraft, Joined } from '../draft.js';
import type { Lighting } from '../focus.js';
import type { BlockPart } from '../hover.js';
import type { Shown } from '../states.js';
import {
  layoutOf,
  linkedColumns,
  sizeOf,
  type DatabaseModel,
  type TableBlock,
  type TypeBlock,
  type ViewBlock,
} from '../model.js';
import {
  addColumn,
  changeColumn,
  changeValue,
  deleteColumn,
  freeName,
  moveColumn,
  newEnum,
  newNamedType,
  newTable,
} from '../table-edits.js';
import { newView } from '../behaviour-edits.js';
import { faceAt, faceOf, fieldAfter, fieldAt, type Face, type Field, type Way } from './fields.js';
import { freePlace, joiningOf, landingOf, type Joining, type Landing } from './gestures.js';
import { detailAt } from '../table-paint.js';
import { splitType } from './types-offered.js';

/** What the desk needs of the board: the page's tables, the objects and what is selected of them, the
 * shell's tool, the history's step, the view, what is seen on top at a point, the keyboard given back,
 * a frame asked for and a word said. */
export interface DeskHost {
  tables: BoardDatabase;
  editor: Pick<BoardEditor, 'keyNow' | 'arrowRoute'>;
  selection: Pick<
    Selection,
    'alone' | 'selected' | 'selectOnly' | 'busy' | 'editing' | 'isLocked' | 'version'
  >;
  shell: Pick<ShellStore, 'get' | 'subscribe'>;
  history: { begin: () => void; end: () => void };
  view: () => View;
  viewport: () => Viewport;
  setView: (view: View) => void;
  setTool: (tool: Tool) => void;
  onObjects: (listener: () => void) => () => void;
  focus: () => void;
  notice: (message: string) => void;
  /** The view moved to a box, then what is there selected. */
  go: (key: string, box: { x: number; y: number; width: number; height: number }) => void;
}

/** What is selected alone, when it is of the database. */
export interface Target {
  kind: 'table' | 'type' | 'view' | 'relation' | 'group';
  key: string;
}

/** What a drag shows: a column following the pointer (`y` from its block's top) and where it lands; or
 * a relation from an edge, `at` the pointer, with the table it is on and what a release makes. */
export type Drag =
  | { kind: 'column'; table: string; column: number; x: number; y: number; landing: Landing }
  | {
      kind: 'relation';
      from: Joined;
      side: 'left' | 'right';
      at: Point;
      over: string | undefined;
      joining: Joining | undefined;
    };

/** What the desk shows: the page's database, what is selected, the column selected of a table, the text
 * open, the column being added as typed so far, and the drag under way. `several` how many objects are
 * selected when there are more than one, and one of them at least is the database's, 0 otherwise. */
export interface DeskState {
  model: DatabaseModel;
  target?: Target | undefined;
  several: number;
  column?: number | undefined;
  field?: Field | undefined;
  row: { name: string; type: string };
  drag?: Drag | undefined;
  /** What may be a slip, how many things there are of each state, and the state shown alone. */
  marks: readonly PageMark[];
  states: Readonly<Record<Shown, number>>;
  only: Shown | undefined;
  /** The role or the function whose tables are lit. */
  lighting?: Lighting | undefined;
  /** What the Relation tool draws next, while it is the tool in use. */
  relating?: Relating | undefined;
  /** What the Table tool makes, while it is the tool in use; and where a view it would make is shown, its
   * middle under the pointer. */
  making?: Making | undefined;
  coming?: Point | undefined;
}

/** What the Table tool makes. */
export type Making = 'table' | 'view';

/** How a relation drawn with its tool is: its counts of rows and whether a foreign key guarantees it. */
export type Relating = Pick<RelationDef, 'fromEnd' | 'toEnd' | 'unenforced'>;

type Press =
  | { kind: 'place'; screen: Point }
  | { kind: 'add'; table: string; screen: Point }
  | { kind: 'column'; table: string; column: number; screen: Point; moved: boolean }
  | {
      kind: 'relation';
      from: Joined;
      side: 'left' | 'right';
      screen: Point;
      moved: boolean;
      tool: boolean;
    }
  | { kind: 'nothing' };

const NO_ROW = { name: '', type: '' };
const MANY_TO_ONE: Relating = { fromEnd: 'many', toEnd: 'one', unenforced: false };

// How near an end of a relation is the board's grip that would pull it off its column
const END_PX = 14;
// What is kept clear around a text being written: the window's sides, and the dock at its foot
const EDGE_PX = 24;
const DOCK_PX = 96;

const PLACED: ReadonlySet<Tool> = new Set<Tool>(['table', 'enum', 'type']);
const OWN_TOOLS: ReadonlySet<Tool> = new Set<Tool>([...PLACED, 'relation', 'group']);

/**
 * DatabaseDesk
 *
 * Usage:  made once by the engine with the page's tables; press(), move(), release(), doubleClick() and
 *         key() answer whether they took what the board was about to do; `get` and `subscribe` fit
 *         useSyncExternalStore; edit() and the setters are the inspector's.
 */
export class DatabaseDesk {
  /** The pointer's look over a part of a table, undefined where the board says it. */
  cursor: string | undefined;
  private state: DeskState;
  private readonly listeners = new Set<() => void>();
  private readonly stops: (() => void)[];
  private held: Press | undefined;
  // The Relation tool's settings, kept as the other tools' are
  private relating = MANY_TO_ONE;
  // The row pressed while the board's selection has the gesture: selected at the release, if its table
  // was selected already
  private pressed: { column: number | undefined; screen: Point } | undefined;
  // A column found from elsewhere, selected once its table is
  private expected: { key: string; column: number } | undefined;
  // The block just made, whose name written is of the same step of the history
  private naming: string | undefined;
  private page: number;
  // What the drawing was last told (tellView)
  private told: { key: string | undefined; column: number | undefined; quiet: boolean } = {
    key: undefined,
    column: undefined,
    quiet: false,
  };

  constructor(private readonly host: DeskHost) {
    const { model, marks, view } = host.tables;
    this.state = {
      model,
      several: 0,
      row: NO_ROW,
      marks,
      states: view.states,
      only: view.only,
    };
    this.page = host.shell.get().page;
    const sync = (): void => {
      this.sync();
    };
    this.stops = [
      host.tables.onChange(sync),
      host.onObjects(sync),
      host.shell.subscribe(() => {
        this.shellChanged();
      }),
    ];
    this.shellChanged();
  }

  readonly get = (): DeskState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** The board's view, for what is drawn over it. */
  get view(): View {
    return this.host.view();
  }

  get viewport(): Viewport {
    return this.host.viewport();
  }

  destroy(): void {
    this.close();
    this.stops.forEach((stop) => {
      stop();
    });
    this.listeners.clear();
  }

  // ---- What is where

  /** The key the page's database has an object by, from any it had. */
  keyOf(key: string): string {
    return this.host.tables.keyOf(key);
  }

  /** A table's, a type's or a view's block as it is now, by any key it had. */
  block(key: string): TableBlock | TypeBlock | ViewBlock | undefined {
    const now = this.host.tables.keyOf(key);
    const { tables, types, views } = this.state.model;
    return tables.get(now) ?? types.get(now) ?? views.get(now);
  }

  /**
   * expect
   *
   * Args:    key: a table's; column: one of its columns
   * Purpose: found by the search or in the marks: once the view is there and the table selected, its column is
   */
  expect(key: string, column: number): void {
    this.expected = { key, column };
    this.sync();
  }

  /** The columns of a table a relation joins. */
  linked(key: string): ReadonlySet<number> | undefined {
    return linkedColumns(this.state.model.relations.values()).get(this.host.tables.keyOf(key));
  }

  /** Where a text is on its block and what it says; undefined for one not shown. */
  face(field: Field): Face | undefined {
    const block = this.block(field.key);
    const { model, row } = this.state;

    if (!block) {
      return undefined;
    }

    const { def } = block;
    const linked = this.linked(field.key);
    const face = faceOf(field, def, model.level, linked, row);

    return face && faceAt(face, field, def, model.level, linked, this.view.scale);
  }

  // The part of a table there, as the drawing shows it: past its sides too when its handles are out
  private partUnder({ x, y }: Point): { block: TableBlock; part: BlockPart } | undefined {
    const { tables } = this.state.model;

    // Another kind of page, once the code is there: nothing is asked at each move of the pointer
    if (tables.size === 0) {
      return undefined;
    }

    const under = this.host.tables.view.partAtPoint(x, y);
    const block = under?.kind === 'block' ? tables.get(under.key) : undefined;
    return under?.kind === 'block' && block ? { block, part: under.part } : undefined;
  }

  // The block there, without what stands past its sides
  private blockAt({ x, y }: Point): TableBlock | TypeBlock | ViewBlock | undefined {
    const under = this.host.tables.view.partAtPoint(x, y, false);
    return under?.kind === 'block' ? this.block(under.key) : undefined;
  }

  // ---- The pointer

  /** The left button pressed; whether the desk takes it. */
  press(input: PointerInput): boolean {
    const { tool } = this.host.shell.get();
    this.held = undefined;
    this.pressed = undefined;

    if (PLACED.has(tool)) {
      this.held = { kind: 'place', screen: input.screen };
      return true;
    }

    if (tool !== 'select' && tool !== 'relation') {
      return false;
    }

    const on = this.partUnder(input.board);

    if (tool === 'relation') {
      this.held = on
        ? {
            kind: 'relation',
            from: joinedAt(on.block.key, on.part),
            side: input.board.x < on.block.x + on.block.width / 2 ? 'left' : 'right',
            screen: input.screen,
            moved: false,
            tool: true,
          }
        : { kind: 'nothing' };
      return true;
    }

    if (!on) {
      return this.onEnd(input);
    }

    if (
      input.shift ||
      input.ctrl === true ||
      this.host.selection.isLocked(this.nameOf(on.block.key))
    ) {
      return false;
    }

    const { part, block } = on;
    const { screen } = input;
    const table = block.key;
    const column = 'column' in part ? (part.column ?? undefined) : undefined;

    if (part.part === 'handle') {
      this.held = {
        kind: 'relation',
        from: { table, column },
        side: part.side,
        screen,
        moved: false,
        tool: false,
      };
      return true;
    }

    if (part.part === 'add') {
      this.held = { kind: 'add', table, screen };
      return true;
    }

    const selected =
      this.state.target?.kind === 'table' && this.isKey(this.state.target.key, table);

    // The row selected moves; any other row moves its table, as any press on a brick does
    if (
      column !== undefined &&
      (part.part === 'grip' || (selected && this.state.column === column))
    ) {
      this.held = { kind: 'column', table, column, screen, moved: false };
      return true;
    }

    this.pressed = selected ? { column, screen } : undefined;
    return false;
  }

  /** The pointer moved; whether the desk follows it. */
  move(input: PointerInput): boolean {
    const { held } = this;
    const { x, y } = input.board;

    if (this.state.making === 'view') {
      this.set({ coming: { x, y } });
    }

    if (held?.kind === 'place' || held?.kind === 'add' || held?.kind === 'nothing') {
      return true;
    }

    if (held) {
      held.moved ||= beyond(held.screen, input.screen);
      const block = this.block(held.kind === 'column' ? held.table : held.from.table);

      if (!held.moved || block?.def.kind !== 'table') {
        return true;
      }

      if (held.kind === 'column') {
        const layout = layoutOf(block.def, this.state.model.level, this.linked(block.key));
        const { table, column } = held;
        const landing = landingOf(block.def, layout, column, y - block.y);
        this.cursor = 'grabbing';
        this.set({
          drag: { kind: 'column', table, column, x: x - block.x, y: y - block.y, landing },
        });
        return true;
      }

      const under = this.blockAt(input.board);
      const target = under && this.state.model.tables.get(under.key);
      const on = target && { block: target, part: this.partIn(target, input.board) };
      const from = { ...held.from, table: block.key };
      this.cursor = 'crosshair';
      this.set({
        drag: {
          kind: 'relation',
          from,
          side: held.side,
          at: { x, y },
          over: target?.key,
          joining: on && joiningOf(this.state.model, from, joinedAt(on.block.key, on.part)),
        },
      });
      return true;
    }

    this.cursor = undefined;
    const { tool } = this.host.shell.get();

    if (tool !== 'select' || this.host.selection.busy) {
      return false;
    }

    const on = this.partUnder(input.board);
    const locked = on && this.host.selection.isLocked(this.nameOf(on.block.key));
    this.cursor =
      on && !locked
        ? on.part.part === 'handle'
          ? 'crosshair'
          : on.part.part === 'grip'
            ? 'grab'
            : on.part.part === 'add'
              ? 'pointer'
              : undefined
        : undefined;

    // The table stays the one pointed at while the pointer is on what stands past its sides
    return this.cursor !== undefined;
  }

  /** The left button let go; whether the desk had it. */
  release(input: PointerInput): boolean {
    const { held, pressed } = this;
    this.held = undefined;
    this.pressed = undefined;

    if (!held) {
      if (pressed && !beyond(pressed.screen, input.screen)) {
        this.set({ column: pressed.column });
      }

      return false;
    }

    const { drag } = this.state;
    this.cursor = undefined;
    this.set({ drag: undefined });

    switch (held.kind) {
      case 'place':
        this.place(input.board);
        break;
      case 'add':
        this.select(held.table);
        this.open({ of: 'column', key: held.table, column: null });
        break;
      case 'column':
        if (drag?.kind === 'column') {
          this.setTable(held.table, (def) => moveColumn(def, held.column, drag.landing.to));
        }

        this.select(held.table);
        this.set({ column: held.column });
        break;
      case 'relation':
        this.drop(held, drag);
        break;
      case 'nothing':
        break;
    }

    return true;
  }

  // A relation let go: made, and selected for the inspector to say more of it
  private drop(held: Extract<Press, { kind: 'relation' }>, drag: Drag | undefined): void {
    if (drag?.kind !== 'relation') {
      // A click on a handle is a click on its row
      if (!held.tool) {
        this.select(held.from.table);
        this.set({ column: held.from.column });
      }

      return;
    }

    if (held.tool) {
      this.host.setTool('select');
    }

    const { joining, over } = drag;

    if (!joining) {
      const target = over === undefined ? undefined : this.state.model.tables.get(over)?.def;

      if (target && over !== held.from.table && !target.columns.some(({ key }) => key)) {
        this.host.notice(`${target.name} has no primary key for a relation to go to.`);
      }

      return;
    }

    let made: string | undefined;
    this.edit(
      (draft) => {
        made = draft.relate(joining.from, joining.to, held.tool ? this.said() : {});
        return made !== undefined;
      },
      () => {
        if (made !== undefined) {
          this.select(made);
        }
      },
    );
  }

  // What the Relation tool says of the next: many rows to one is only what is most common, and leaves the
  // relation to be read from its columns, one to one when they hold each value once
  private said(): Partial<Relating> {
    const { fromEnd, toEnd, unenforced } = this.relating;
    return fromEnd === 'many' && toEnd === 'one' ? { unenforced } : { fromEnd, toEnd, unenforced };
  }

  /** The Relation tool's settings changed: what is drawn next takes them. */
  setRelating(fields: Partial<Relating>): void {
    this.relating = { ...this.relating, ...fields };
    this.set({ relating: this.relating });
    this.host.focus();
  }

  /** What the Table tool makes next chosen: a table each time the tool is taken up. */
  setMaking(making: Making): void {
    this.set({ making, coming: undefined });
    this.host.focus();
  }

  /** A double click: the text under it opened; whether there was a block of the database there. */
  doubleClick(input: PointerInput): boolean {
    if (this.host.shell.get().tool !== 'select') {
      return false;
    }

    const { x, y } = input.board;
    const block = this.blockAt(input.board);

    if (!block) {
      // A relation's line says nothing of its own: no label opens on it
      return (
        this.state.target?.kind === 'relation' &&
        this.host.tables.view.partAtPoint(x, y)?.kind === 'relation'
      );
    }

    if (this.host.selection.isLocked(this.nameOf(block.key))) {
      return true;
    }

    const { level } = this.state.model;
    const field = fieldAt(
      block.key,
      block.def,
      level,
      this.linked(block.key),
      x - block.x,
      y - block.y,
    );

    if (field) {
      this.select(block.key);
      this.open(field);
    }

    return true;
  }

  /** The pointer left the board. */
  leave(): void {
    this.set({ coming: undefined });

    if (!this.held) {
      this.cursor = undefined;
    }
  }

  // ---- The keys

  /** A key pressed on the board; whether the desk takes it. */
  key(pressed: KeyInput): boolean {
    const { tool } = this.host.shell.get();

    if (pressed.key === 'Escape' && this.held) {
      this.held = { kind: 'nothing' };
      this.set({ drag: undefined });
      return true;
    }

    if (pressed.ctrl || this.held) {
      return false;
    }

    if (pressed.key === 'Enter' && PLACED.has(tool)) {
      this.place();
      return true;
    }

    const { target, column } = this.state;
    const { selection } = this.host;

    if (tool !== 'select' || !target || selection.busy || selection.editing !== undefined) {
      return false;
    }

    if (target.kind === 'relation') {
      return pressed.key === 'Enter' && !pressed.shift;
    }

    // A group's name is its frame's, written as any frame's
    if (target.kind === 'group') {
      return false;
    }

    const block = this.block(target.key);

    if (!block || selection.isLocked(this.nameOf(block.key))) {
      return false;
    }

    if ((pressed.key === 'Enter' && !pressed.shift) || pressed.key === 'F2') {
      this.open(
        column === undefined
          ? { of: 'name', key: target.key }
          : { of: 'column', key: target.key, column },
      );
      return true;
    }

    return column !== undefined && block.def.kind === 'table'
      ? this.columnKey(pressed, target.key, block.def, column)
      : false;
  }

  // A key on the column selected
  private columnKey(pressed: KeyInput, table: string, def: TableDef, column: number): boolean {
    const one = def.columns.find(({ id }) => id === column);

    if (!one) {
      return false;
    }

    const change = (fields: Parameters<typeof changeColumn>[2]): true => {
      this.setTable(table, (now) => changeColumn(now, column, fields));
      return true;
    };
    const step = pressed.key === 'ArrowUp' ? -1 : pressed.key === 'ArrowDown' ? 1 : 0;

    if (step !== 0) {
      const rows = this.rowsOf(table, def);
      const next = rows[rows.indexOf(column) + step];

      if (next === undefined) {
        return true;
      }

      if (pressed.alt === true) {
        // Past the next row shown, those hidden between them left where they are
        const to = def.columns.findIndex(({ id }) => id === next);
        this.setTable(table, (now) => moveColumn(now, column, to));
      } else {
        this.set({ column: next });
        this.see({ of: 'column', key: table, column: next });
      }

      return true;
    }

    switch (pressed.key) {
      case 'Escape':
        this.set({ column: undefined });
        return true;
      case 'Tab':
        this.open({ of: pressed.shift ? 'column' : 'type', key: table, column });
        return true;
      case 'Delete':
      case 'Backspace':
        this.deleteColumn(table, column);
        return true;
      case 'ArrowLeft':
      case 'ArrowRight':
        // They would move the table from under the column
        return true;
    }

    if (pressed.shift || pressed.alt === true) {
      return false;
    }

    switch (pressed.key.toLowerCase()) {
      case 'k':
        return change({ key: !one.key });
      case 'n':
        return change({ empty: !one.empty });
      case 'u':
        return change({ unique: !one.unique });
      default:
        return false;
    }
  }

  private rowsOf(key: string, def: TableDef): number[] {
    return layoutOf(def, this.state.model.level, this.linked(key)).rows.map(({ column }) => column);
  }

  // ---- The texts

  /** A text opened where it is; the one open before is left as it is written. */
  open(field: Field): void {
    this.set({ field, row: NO_ROW, column: columnOf(field) });
    this.see(field);
  }

  /**
   * write
   *
   * Args:    field: the one left, as `get().field` gave it; text: what it says; way: where to go next,
   *          nowhere when the keyboard went elsewhere
   * Purpose: what was written is kept, one step of the history (a column added is one with its type), and
   *          the next text opens. A name left empty is not one: what was there stays
   */
  write(field: Field, text: string, way?: Way): void {
    // Already left: the browser tells of it once more as the field goes
    if (this.state.field !== field) {
      return;
    }

    const block = this.block(field.key);

    if (!block) {
      this.close();
      return;
    }

    if ('column' in field && field.column === null) {
      this.writeRow(field, text, way);
      return;
    }

    this.keep(field, text);
    const made = this.naming !== undefined;
    this.endNaming();
    this.go(field, way, made);
  }

  /** The text open given up: nothing changes, its column stays selected. */
  giveUp(): void {
    const { field } = this.state;

    if (field) {
      this.close(columnOf(field) ?? undefined);
      this.host.focus();
    }
  }

  // The column being added: its name then its type, written once whole
  private writeRow(field: Field & { of: 'column' | 'type' }, text: string, way?: Way): void {
    const row = { ...this.state.row, [field.of === 'column' ? 'name' : 'type']: text.trim() };
    const other = field.of === 'column' ? 'type' : 'column';

    // From one to the other, nothing is written yet
    if ((way === 'tab' && field.of === 'column' && row.name !== '') || way === 'back') {
      if (field.of === 'type' || row.name !== '') {
        this.set({ row, field: { of: other, key: field.key, column: null } });
        return;
      }
    }

    if (row.name === '') {
      const block = this.block(field.key);
      const last =
        block?.def.kind === 'table' ? this.rowsOf(field.key, block.def).at(-1) : undefined;
      // An arrow or Shift+Tab goes back among those there are; else the writing ends here
      if ((way === 'up' || way === 'back') && last !== undefined) {
        this.open({ of: way === 'back' ? 'type' : 'column', key: field.key, column: last });
      } else {
        this.close(way === undefined ? undefined : last);

        if (way !== undefined) {
          this.host.focus();
        }
      }

      return;
    }

    let made: number | undefined;
    this.setTable(field.key, (def) => {
      const added = addColumn(def, { name: row.name, ...splitType(row.type) });
      made = added?.column;
      return added?.table ?? def;
    });

    if (way === 'enter' || way === 'tab') {
      this.open({ of: 'column', key: field.key, column: null });
    } else {
      this.close(way === undefined ? undefined : made);

      if (way !== undefined) {
        this.host.focus();
      }
    }
  }

  // What a text says from now on, when it changed and may be so
  private keep(field: Field, text: string): void {
    const said = text.trim();

    if (this.face(field)?.text === text) {
      return;
    }

    switch (field.of) {
      case 'name':
        this.rename(field.key, said);
        break;
      case 'schema':
        this.setNamed(field.key, { schema: said });
        break;
      case 'column':
      case 'type': {
        const { column } = field;

        if (column !== null && (said !== '' || field.of === 'type')) {
          this.setTable(field.key, (def) =>
            changeColumn(def, column, field.of === 'type' ? splitType(said) : { name: said }),
          );
        }

        break;
      }
      case 'value':
        this.setType(field.key, (def) =>
          def.kind === 'enum' ? changeValue(def, field.at, { name: said }) : def,
        );
        break;
      case 'base':
      case 'check':
        this.setType(field.key, (def) =>
          def.kind === 'type'
            ? { ...def, ...(field.of === 'base' ? splitType(said) : { check: said }) }
            : def,
        );
        break;
    }
  }

  // On to the next text, or the keyboard back to the board
  private go(field: Field, way: Way | undefined, made: boolean): void {
    const block = this.block(field.key);
    const next =
      way && block
        ? fieldAfter(
            field,
            way,
            block.def,
            block.def.kind === 'table'
              ? layoutOf(block.def, this.state.model.level, this.linked(field.key))
              : undefined,
            made,
          )
        : undefined;

    // An empty value at the end of an enum ends the writing
    const ended =
      field.of === 'value' &&
      next?.of === 'value' &&
      block?.def.kind === 'enum' &&
      next.at > block.def.values.length;

    if (next && !ended) {
      this.open(next);
      return;
    }

    this.close(way === undefined ? undefined : (columnOf(field) ?? undefined));

    if (way !== undefined) {
      this.host.focus();
    }
  }

  private close(column?: number): void {
    this.endNaming();
    this.set({ field: undefined, row: NO_ROW, column });
  }

  private endNaming(): void {
    if (this.naming !== undefined) {
      this.naming = undefined;
      this.host.history.end();
    }
  }

  // The view moved by what is missing for a text to be seen whole, its zoom kept; but at 100 % on the text
  // when the board is too small for the tables to say theirs: nobody could read what they write
  private see(field: Field): void {
    const block = this.block(field.key);
    const face = this.face(field);

    if (!block || !face) {
      return;
    }

    const [view, viewport] = [this.host.view(), this.host.viewport()];

    if (detailAt(view.scale) !== 'full') {
      this.host.setView({
        centerX: block.x + face.box.x + face.box.width / 2,
        centerY: block.y + face.box.y + face.box.height / 2,
        scale: 1,
      });
      return;
    }

    const corner = boardToScreen(view, viewport, {
      x: block.x + face.box.x,
      y: block.y + face.box.y,
    });
    const missing = (from: number, size: number, room: number, foot: number): number =>
      Math.min(from - EDGE_PX, Math.max(from + size * view.scale + foot - room, 0)) / view.scale;
    const dx = missing(corner.x, face.box.width, viewport.width, EDGE_PX);
    const dy = missing(corner.y, face.box.height, viewport.height, DOCK_PX);

    if (dx !== 0 || dy !== 0) {
      this.host.setView({ ...view, centerX: view.centerX + dx, centerY: view.centerY + dy });
    }
  }

  // ---- The edits

  /**
   * edit
   *
   * Args:    make: changes the draft; then: called once the page is so, at once when it can be
   * Purpose: one step of the history, as BoardDatabase.edit()
   */
  edit(make: (draft: DatabaseDraft) => boolean | undefined, then?: () => void): void {
    const { tables } = this.host;
    const before = tables.model;
    const done = tables.edit(make);

    if (tables.model !== before) {
      this.sync();
      then?.();
      return;
    }

    void done.then((changed) => {
      if (changed) {
        then?.();
      }
    });
  }

  /** A table changed by an edit of its definition; nothing when it gives the same one. */
  setTable(key: string, change: (def: TableDef) => TableDef): void {
    this.edit((draft) => {
      const now = this.host.tables.keyOf(key);
      const def = draft.table(now);
      const next = def && change(def);

      if (!next || next === def) {
        return false;
      }

      draft.setTable(now, next);
      return true;
    });
  }

  /** An enum or a named type, the same way. */
  setType(key: string, change: (def: TypeDef) => TypeDef): void {
    this.edit((draft) => {
      const now = this.host.tables.keyOf(key);
      const def = draft.typeOf(now);
      const next = def && change(def);

      if (!next || next === def) {
        return false;
      }

      draft.setType(now, next);
      return true;
    });
  }

  /** A view, the same way. */
  setView(key: string, change: (def: ViewDef) => ViewDef): void {
    this.edit((draft) => {
      const now = this.host.tables.keyOf(key);
      const def = draft.viewOf(now);
      const next = def && change(def);

      if (!next || next === def) {
        return false;
      }

      draft.setView(now, next);
      return true;
    });
  }

  /** What the page holds that is no block, its roles, its functions, the same way: what names one called
   * otherwise follows, in the same step. */
  setPage(change: (page: PageDef) => PageDef): void {
    this.edit((draft) => {
      const next = change(draft.page);

      if (next === draft.page) {
        return false;
      }

      draft.setPage(next);
      return true;
    });
  }

  /** What tables, enums, named types and views all have. */
  setNamed(
    key: string,
    fields: Partial<Pick<TableDef, 'schema' | 'name' | 'purpose' | 'state'>>,
  ): void {
    this.setTable(key, (def) => ({ ...def, ...fields }));
    this.setType(key, (def) => ({ ...def, ...fields }));
    this.setView(key, (def) => ({ ...def, ...fields }));
  }

  /** A block given another name, its own kept for an empty one. */
  rename(key: string, name: string): void {
    const said = name.trim();

    if (said !== '' && said !== this.block(key)?.def.name) {
      this.setNamed(key, { name: said });
    }
  }

  // ---- The page's own panel

  setLevel(level: Level): void {
    this.host.tables.setLevel(level);
  }

  /** One state shown alone; undefined for the whole page. */
  showOnly(state: Shown | undefined): void {
    this.host.tables.showOnly(state);
  }

  /** What a role may touch, or the tables a function serves, lit alone; undefined for neither. */
  light(focus: Lighting | undefined): void {
    this.host.tables.light(focus);
  }

  /** The page shown, by its id. */
  get pageId(): number {
    return this.page;
  }

  /** Nothing selected: the panel is the page's. */
  showPage(): void {
    this.host.selection.selectOnly([]);
  }

  /** The view moved to what a mark is on, selected. */
  goToMark(mark: PageMark): void {
    this.host.tables.goTo(mark);
  }

  /** What a mark is on, by its name: a table, a column, or the column a relation points by. */
  nameOfMark(mark: PageMark): string {
    return this.host.tables.nameOfMark(mark);
  }

  /** Every block placed again by its relations; settles once it is done. */
  async arrange(): Promise<void> {
    await this.host.tables.arrange();
  }

  /** A column of the table selected, or none, as a click on its row does; shown when it is out of view. */
  selectColumn(column: number | undefined): void {
    const { target } = this.state;

    if (target?.kind === 'table') {
      this.set({ column, field: undefined });

      if (column !== undefined) {
        this.see({ of: 'column', key: target.key, column });
      }
    }
  }

  /** The view moved to a table, selected. */
  goTo({ key, x, y, width, height }: TableBlock | TypeBlock | ViewBlock): void {
    this.host.go(key, { x, y, width, height });
  }

  /** What a group says of itself; an empty name keeps its own. */
  setGroup(key: string, fields: { name?: string } & Partial<Omit<GroupDef, 'kind'>>): void {
    const { name, ...said } = fields;
    this.edit((draft) => {
      const now = this.host.tables.keyOf(key);
      const def = draft.group(now);

      if (!def || name === '') {
        return false;
      }

      draft.setGroup(now, { ...def, ...said }, name);
      return true;
    });
  }

  /** The look of the next group drawn: the tint the fewest of the page's groups have, its fill and its colour. */
  get tint(): { fill: number; color: number } {
    const color = nextTint([...this.state.model.groups.values()].map((group) => group.color));
    return { fill: color, color };
  }

  setColour(key: string, color: number): void {
    this.edit((draft) => {
      draft.place(this.host.tables.keyOf(key), { color });
      return true;
    });
  }

  setRelation(key: string, fields: Partial<Omit<RelationDef, 'kind'>>): void {
    this.edit((draft) => {
      draft.setRelation(key, fields);
      return true;
    });
  }

  /** A relation of one column made to go to another table's primary key, all it says kept. */
  setTarget(key: string, table: string): void {
    this.edit((draft) => {
      const link = draft.relations.get(key);
      const column = link?.def.pairs[0]?.[0];

      if (!link || column === undefined) {
        return false;
      }

      const { name, onDelete, unenforced, purpose, state } = link.def;
      draft.unrelate(key);
      const said = { name, onDelete, unenforced, purpose, state };
      return draft.relate({ table: link.from, column }, { table }, said) !== undefined;
    });
  }

  /** A relation deleted; its columns stay. */
  deleteRelation(key: string): void {
    this.edit((draft) => {
      draft.unrelate(key);
      return true;
    });
  }

  /** A column deleted, the one after it selected, or the one before the last. */
  deleteColumn(key: string, column: number): void {
    const block = this.block(key);

    if (block?.def.kind !== 'table') {
      return;
    }

    const rows = this.rowsOf(key, block.def);
    const at = rows.indexOf(column);
    this.setTable(key, (def) => deleteColumn(def, column));
    this.set({ column: rows[at + 1] ?? rows[at - 1] });
  }

  /**
   * place
   *
   * Args:    at: where the pointer is; the nearest free place to the view's middle without it
   * Purpose: the block of the tool in use made there, its name open: one step of the history with the
   *          name it is given. In a group, it takes the group's colour
   */
  private place(at?: Point): void {
    const { tool } = this.host.shell.get();
    const def =
      tool === 'table'
        ? this.state.making === 'view'
          ? newView('view')
          : newTable('table')
        : tool === 'enum'
          ? newEnum('enum')
          : newNamedType('type');
    const { model } = this.state;
    const size = sizeOf(def, model.level);
    const { centerX: x, centerY: y } = this.host.view();
    const corner = at
      ? { x: at.x - size.width / 2, y: at.y - size.height / 2 }
      : freePlace(model, { x, y }, size);
    // The group it will lie in, the innermost its middle is in, as the board puts it (containers.ts)
    const middle = { x: corner.x + size.width / 2, y: corner.y + size.height / 2 };
    const color = [...model.groups.values()]
      .filter(
        (group) =>
          group.x <= middle.x &&
          group.y <= middle.y &&
          group.x + group.width > middle.x &&
          group.y + group.height > middle.y,
      )
      .sort((a, b) => a.width * a.height - b.width * b.height)[0]?.color;
    let key: string | undefined;
    this.close();
    this.host.history.begin();
    this.naming = '';
    this.host.setTool('select');
    this.edit(
      (draft) => {
        const names =
          def.kind === 'table' || def.kind === 'view' ? draft.tableNames() : draft.typeNames();
        const free = freeName(def.name, names);
        key =
          def.kind === 'table'
            ? draft.addTable({ ...def, name: free }, corner, color)
            : def.kind === 'view'
              ? draft.addView({ ...def, name: free }, corner, color)
              : draft.addType({ ...def, name: free }, corner, color);
        return true;
      },
      () => {
        if (key !== undefined) {
          this.naming = key;
          this.select(key);
          this.open({ of: 'name', key });
        }
      },
    );

    // Not made at once (the page still being read, or refused): a step of its own then
    if (this.naming === '') {
      this.endNaming();
    }
  }

  // ---- What it follows

  // The key the board knows an object by now
  private nameOf(key: string): string {
    return isArrowKey(key) ? key : this.host.editor.keyNow(key);
  }

  // An object selected alone, and known here to be before anything else is asked of it
  private select(key: string): void {
    this.host.selection.selectOnly([this.nameOf(key)]);
    this.sync();
  }

  // Whether two keys are one block's: saved, it has another than the one it was made by
  private isKey(a: string, b: string): boolean {
    const { tables } = this.host;
    return tables.keyOf(a) === tables.keyOf(b);
  }

  private partIn(block: TableBlock, { x, y }: Point): BlockPart | undefined {
    const layout = layoutOf(block.def, this.state.model.level, this.linked(block.key));
    return partAt(layout, x - block.x, y - block.y) ?? undefined;
  }

  // Near an end of the relation selected: it never leaves its column by being pulled
  private onEnd(input: PointerInput): boolean {
    const { target } = this.state;
    const drawn = target?.kind === 'relation' ? this.host.editor.arrowRoute(target.key) : undefined;

    if (!drawn || drawn.count < 2) {
      return false;
    }

    const reach = END_PX / input.scale;
    const last = (drawn.count - 1) * 2;
    const near = [0, last].some(
      (at) =>
        Math.hypot(
          input.board.x - (drawn.route[at] ?? 0),
          input.board.y - (drawn.route[at + 1] ?? 0),
        ) <= reach,
    );

    if (near) {
      this.held = { kind: 'nothing' };
    }

    return near;
  }

  private shellChanged(): void {
    const { page, tool, notebook } = this.host.shell.get();
    this.cursor = undefined;

    if (page !== this.page) {
      this.page = page;
      this.held = undefined;
      const kind = notebook.pages.find(({ id }) => id === page)?.kind;

      // A tool one page has and the other has not
      if (
        kind === 'database' ? !KEPT_TOOLS.has(tool) && !OWN_TOOLS.has(tool) : OWN_TOOLS.has(tool)
      ) {
        this.host.setTool('select');
      }
    }

    const relating = this.host.shell.get().tool === 'relation' ? this.relating : undefined;

    if (relating !== this.state.relating) {
      this.set({ relating });
    }

    if ((tool === 'table') !== (this.state.making !== undefined)) {
      this.set({ making: tool === 'table' ? 'table' : undefined, coming: undefined });
    }
  }

  // The page's database, and what of it is selected, read again
  private sync(): void {
    const { selection, tables } = this.host;
    const { model, view } = tables;

    // Something selected since: the panel that asked for the light has gone, and with it what would end it. Told
    // of it, the desk is back here
    if (view.lighting && selection.selected.size > 0 && selection.version !== view.lightingSince) {
      tables.light(undefined);
      return;
    }

    const { alone } = selection;
    const was = this.state;
    const now = alone === undefined ? undefined : this.targetOf(alone, model);
    const same =
      now?.kind === was.target?.kind &&
      now !== undefined &&
      was.target !== undefined &&
      (now.key === was.target.key || this.isKey(now.key, was.target.key));
    // A block saved meanwhile is the same: the key it is known by here stays the one it had, so that
    // what is being written in the inspector is not begun again
    const target = same ? was.target : now;
    const table = target?.kind === 'table' ? model.tables.get(tables.keyOf(target.key)) : undefined;
    const { field } = was;
    const lost =
      field !== undefined &&
      !model.tables.has(tables.keyOf(field.key)) &&
      !model.types.has(tables.keyOf(field.key)) &&
      !model.views.has(tables.keyOf(field.key));

    if (lost) {
      this.endNaming();
    }

    const { expected } = this;
    const found =
      expected && target?.kind === 'table' && this.isKey(target.key, expected.key)
        ? expected.column
        : undefined;

    if (found !== undefined) {
      this.expected = undefined;
    }

    const column = found ?? (same ? was.column : undefined);

    this.set({
      model,
      marks: tables.marks,
      states: tables.view.states,
      only: tables.view.only,
      lighting: tables.view.lighting,
      target,
      several:
        alone === undefined &&
        [...selection.selected].some((key) => this.targetOf(key, model) !== undefined)
          ? selection.selected.size
          : 0,
      column: table?.def.columns.some(({ id }) => id === column) === true ? column : undefined,
      field: lost ? undefined : field,
    });
  }

  private targetOf(key: string, model: DatabaseModel): Target | undefined {
    if (isArrowKey(key)) {
      return model.relations.has(key) ? { kind: 'relation', key } : undefined;
    }

    const block = this.host.tables.keyOf(key);
    return model.tables.has(block)
      ? { kind: 'table', key: block }
      : model.types.has(block)
        ? { kind: 'type', key: block }
        : model.views.has(block)
          ? { kind: 'view', key: block }
          : model.groups.has(block)
            ? { kind: 'group', key: block }
            : undefined;
  }

  // What is drawn follows: the ties of the column selected are the ones lit, and nothing is lit, dimmed nor
  // said by a card while a text is written or something is dragged
  private tellView(): void {
    const { target, column, field, drag } = this.state;
    const { tables } = this.host;
    const told = {
      key: target?.kind === 'table' && column !== undefined ? tables.keyOf(target.key) : undefined,
      column,
      quiet: field !== undefined || drag !== undefined,
    };
    const { told: before } = this;
    this.told = told;

    if (told.key !== before.key || told.column !== before.column) {
      tables.view.selectColumn(told.key ?? '', told.key === undefined ? null : (column ?? null));
    }

    if (told.quiet !== before.quiet) {
      tables.view.quiet(told.quiet);
    }
  }

  private set(values: Partial<DeskState>): void {
    const changed = (Object.keys(values) as (keyof DeskState)[]).some(
      (name) => values[name] !== this.state[name],
    );

    if (!changed) {
      return;
    }

    this.state = { ...this.state, ...values };
    this.tellView();

    for (const listener of this.listeners) {
      listener();
    }
  }
}

// The tools of a whiteboard a database page keeps
const KEPT_TOOLS: ReadonlySet<Tool> = new Set<Tool>([
  'select',
  'hand',
  'pencil',
  'note',
  'text',
  'remark',
]);

const beyond = (from: Point, to: Point): boolean =>
  Math.hypot(to.x - from.x, to.y - from.y) >= DRAG_THRESHOLD_PX;

const columnOf = (field: Field): number | undefined =>
  'column' in field ? (field.column ?? undefined) : undefined;

const joinedAt = (table: string, part: BlockPart | undefined): Joined => ({
  table,
  column: part && 'column' in part ? (part.column ?? undefined) : undefined,
});
