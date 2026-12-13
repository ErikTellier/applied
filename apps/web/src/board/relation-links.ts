// Making a Database page's relations with the pointer (docs/specs/database-editor.md, item 17):
// hovering a table's row shows a handle on each side of it (HANDLE_ZONE wide, inside the card, as
// workbench's); a drag from one draws the relation, the arrows' store's draft, routed and drawn
// as every relation; dropped on another table's row it joins the two columns, dropped on the
// table anywhere else it joins its primary key. The Relation tool (R) does the same by two clicks
// (or one drag) from row to row. Made, the relation is one change with the foreign key's type
// when it had none, so one undo takes both. The ends of a selected relation are dragged by the
// selection as any arrow's; rowAnchor() puts them on the rows here, and the editor reads their
// columns from where they land (followRelations, database-relations.ts). With several columns of
// a table selected, a drag from the handle of one of them makes one composite relation from all
// of them (docs/specs/database-relations-plus.md, item 3).
import {
  ARROW_TEXT_SIZE,
  ARROW_THIN,
  HEAD_ONE,
  HEAD_ZERO_OR_MANY,
  LABEL_MIDDLE,
  ROUTE_ELBOW,
  SIDE_E,
  SIDE_W,
} from '@applied/contracts/arrow';
import { COLOR_INK } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { ROLE_RELATION, ROLE_TABLE } from '../diagrams/database.js';
import {
  columnAt,
  columnOfAt,
  handleAt,
  keyColumnOf,
  makeRelation,
  placedEnds,
  rowUnder,
  tableOfText,
} from '../diagrams/database-relations.js';
import { withPairs, writeRelation, type TableDef } from '../diagrams/database-model.js';
import { pairColumns } from '../diagrams/relation-ends.js';
import type { Anchor } from './arrow-route.js';
import type { ArrowCreation, ToolBrick } from './arrow-creation.js';
import { DRAFT_KEY, type ArrowStore, type PageArrow } from './arrows.js';
import type { EditChange } from './board-editor.js';
import type { Point } from './camera.js';
import { DRAG_THRESHOLD_PX, type PointerInput } from './selection.js';

/**
 * RowHandles
 *
 * Usage:  the handles the overlay draws (selection-overlay.ts), written in place: the table
 * brick's key and rectangle, the row hovered (-1 for none), the side whose handle is under the
 * pointer (0 for none); `version` changes with any of them, so the overlay draws again.
 */
export interface RowHandles {
  version: number;
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  index: number;
  side: number;
}

/**
 * LinkWorld
 *
 * Usage:  the page as the relations' gestures read and change it.
 * Fields:
 *   - database:  whether the page shown is a Database page
 *   - brickAt:   the key of the top brick under a board point
 *   - fieldsOf:  a brick's fields
 *   - apply:     a batch applied as one step of the history; false when refused (thrown)
 *   - tableEdit: the change setting a table's definition (its text, and its size from it)
 *   - nextRef:   a new reference of the page's own
 *   - selectedColumns: the columns selected in a table (none when it is not the one selected)
 *   - made:      called with a relation made (selected, the tool back to Select)
 *   - onChange:  called when the handles or the draft changed, for a frame to be drawn
 */
export interface LinkWorld {
  database: () => boolean;
  brickAt: (x: number, y: number) => string | undefined;
  fieldsOf: (key: string) => BrickFields | undefined;
  apply: (changes: EditChange[]) => boolean;
  tableEdit: (key: string, table: TableDef) => EditChange;
  nextRef: () => string;
  selectedColumns: (key: string) => readonly number[];
  made: (key: string) => void;
  onChange: () => void;
}

// A relation being drawn: from a table's column (its columns, in the table's order, for a
// composite key), the press's place on the screen, whether the pointer went past the drag
// threshold, and whether the Relation tool draws it (two clicks)
interface Gesture {
  key: string;
  column: number;
  columns: number[];
  screen: Point;
  dragged: boolean;
  tool: boolean;
}

// A table under a point, with its fields and definition
interface Met {
  key: string;
  fields: BrickFields;
  table: TableDef;
}

/**
 * RelationLinks
 *
 * Usage:  press(), move(), release() the left button with the tool in use; each returns whether
 *         it took the input (the selection then leaves it alone). cancel() on Escape, a tool
 *         changed or the pointer gone. `handles` is what the overlay draws; `cursor` the
 *         pointer's shape over a handle.
 */
export class RelationLinks {
  /** The handles of the row hovered, for the overlay. */
  readonly handles: RowHandles = {
    version: 0,
    key: '',
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    index: -1,
    side: 0,
  };
  private gesture: Gesture | undefined;

  constructor(
    private readonly world: LinkWorld,
    private readonly store: ArrowStore,
    private readonly creation: ArrowCreation,
  ) {
    // An arrow's end dragged or drawn onto a table lands on a row's middle (item 17)
    creation.rowAnchor = (met, x, y) => this.rowAnchor(met, x, y);
  }

  /** Whether a relation is being drawn. */
  get busy(): boolean {
    return this.gesture !== undefined;
  }

  /** The pointer's shape: a crosshair over a handle or while drawing, undefined otherwise. */
  get cursor(): string | undefined {
    return this.gesture !== undefined || this.handles.side !== 0 ? 'crosshair' : undefined;
  }

  /**
   * press
   *
   * Args:    input: the left button pressed; tool: the tool in use
   * Returns: whether the press is the relations': on a row's handle with Select, anywhere with
   *          the Relation tool on a Database page
   */
  press(input: PointerInput, tool: string): boolean {
    if (!this.world.database() || (tool !== 'select' && tool !== 'relation')) {
      return false;
    }

    const relationTool = tool === 'relation';

    // The second click of the Relation tool: the relation made where it lands
    if (this.gesture?.tool === true) {
      this.finish(input);
      return true;
    }

    const met = this.tableAt(input.board.x, input.board.y);
    const handle = met && handleAt(met.fields, met.table, input.board.x, input.board.y);
    const row = met && rowUnder(met.fields, met.table, input.board.x, input.board.y);
    const column = relationTool ? (row?.column ?? (met && keyColumnOf(met.table))) : handle?.column;

    if (!met || column === undefined) {
      return relationTool;
    }

    // Pressed on one of several columns selected: all of them, in the table's order
    const selected = this.world.selectedColumns(met.key);
    const columns =
      selected.length > 1 && selected.includes(column)
        ? met.table.columns.filter((item) => selected.includes(item.id)).map((item) => item.id)
        : [column];

    this.gesture = {
      key: met.key,
      column,
      columns,
      screen: input.screen,
      dragged: false,
      tool: relationTool,
    };
    this.world.onChange();
    return true;
  }

  /**
   * move
   *
   * Args:    input: the pointer; tool: the tool in use
   * Returns: whether the move is the relations' (a relation being drawn); otherwise the handles
   *          of the row under the pointer are shown, and the move left to the others
   */
  move(input: PointerInput, tool: string): boolean {
    const gesture = this.gesture;

    if (!gesture) {
      this.hover(
        this.world.database() && (tool === 'select' || tool === 'relation') ? input : undefined,
      );
      return false;
    }

    gesture.dragged ||= beyond(gesture.screen, input.screen);

    // The Relation tool's draft follows the pointer after its first click too
    if (gesture.dragged || gesture.tool) {
      this.draw(gesture, input);
    }

    return true;
  }

  /**
   * release
   *
   * Args:    input: the left button released
   * Returns: whether the release is the relations'. A drag ends the relation where it drops; a
   *          click of the Relation tool waits for the second
   */
  release(input: PointerInput): boolean {
    const gesture = this.gesture;

    if (!gesture) {
      return false;
    }

    if (gesture.dragged || beyond(gesture.screen, input.screen)) {
      this.finish(input);
    } else if (!gesture.tool) {
      this.cancel();
    }

    return true;
  }

  /**
   * leave
   *
   * Purpose: the handles hidden once the pointer leaves the board (a relation being drawn goes
   * on, as the arrow tool's)
   */
  leave(): void {
    this.hover(undefined);
  }

  /**
   * cancel
   *
   * Purpose: the relation being drawn dropped (Escape, another tool), its draft and the handles
   * hidden
   */
  cancel(): void {
    const drawing = this.gesture !== undefined;
    this.gesture = undefined;

    if (drawing) {
      this.store.remove(DRAFT_KEY);
      this.creation.clearTarget();
      this.world.onChange();
    }

    this.hover(undefined);
  }

  // The handles of the row under the pointer, none without one
  private hover(input: PointerInput | undefined): void {
    const met = input ? this.tableAt(input.board.x, input.board.y) : undefined;
    const row = met && input && rowUnder(met.fields, met.table, input.board.x, input.board.y);
    const handle = met && input && handleAt(met.fields, met.table, input.board.x, input.board.y);
    const handles = this.handles;
    // The table shown only while a row of it is under the pointer
    const shown = met !== undefined && row !== undefined ? met : undefined;
    const key = shown?.key ?? '';
    const index = row?.index ?? -1;
    const side = handle?.side ?? 0;
    const fields = shown?.fields;

    if (
      handles.key === key &&
      handles.index === index &&
      handles.side === side &&
      handles.x === (fields?.x ?? 0) &&
      handles.y === (fields?.y ?? 0) &&
      handles.width === (fields?.width ?? 0) &&
      handles.height === (fields?.height ?? 0)
    ) {
      return;
    }

    handles.key = key;
    handles.index = index;
    handles.side = side;
    handles.x = fields?.x ?? 0;
    handles.y = fields?.y ?? 0;
    handles.width = fields?.width ?? 0;
    handles.height = fields?.height ?? 0;
    handles.version += 1;
    this.world.onChange();
  }

  // The draft: from the gesture's column to the row (or the table) near the pointer, or to the
  // pointer
  private draw(gesture: Gesture, input: PointerInput): void {
    const start = this.tableOf(gesture.key);

    if (!start) {
      this.cancel();
      return;
    }

    const end = this.creation.endFor(input, gesture.tool ? null : gesture.key);
    const met = end.brick === null ? undefined : this.tableOf(end.brick);
    let startEnd: PageArrow['start'];

    if (met) {
      const to = columnOfAt(met.table, end.at, met.fields.height);
      const pairs = pairColumns(start.table, gesture.columns, met.table, to);
      const placed = placedEnds(
        start.fields,
        start.table,
        met.fields,
        met.table,
        withPairs({ from: 0, to: 0, onDelete: null, onUpdate: null, name: null }, pairs),
      );
      startEnd = { brick: gesture.key, ...placed.start };
    } else {
      const side = end.x >= start.fields.x + start.fields.width / 2 ? SIDE_E : SIDE_W;
      const at = columnAt(start.table, gesture.column, start.fields.height);
      startEnd = {
        brick: gesture.key,
        side,
        at,
        x: side === SIDE_E ? start.fields.x + start.fields.width : start.fields.x,
        y: start.fields.y + at * start.fields.height,
      };
    }

    this.store.put(DRAFT_KEY, undefined, relationArrow(startEnd, end, ''), 0);
    this.world.onChange();
  }

  // The relation made where the pointer is: onto a table's row, or its key; nothing elsewhere,
  // nor onto the very column it starts from
  private finish(input: PointerInput): void {
    const gesture = this.gesture;

    if (!gesture) {
      return;
    }

    const end = this.creation.endFor(input, gesture.tool ? null : gesture.key);
    this.cancel();
    const start = this.tableOf(gesture.key);
    const met = end.brick === null ? undefined : this.tableOf(end.brick);

    if (!start || !met) {
      return;
    }

    const to = columnOfAt(met.table, end.at, met.fields.height);
    const made = makeRelation(met.key === start.key, start.table, gesture.columns, met.table, to);

    if (!made) {
      return;
    }

    const placed = placedEnds(start.fields, start.table, met.fields, met.table, made.relation);
    const ref = `a:${this.world.nextRef()}`;
    const arrow = {
      ...relationArrow(
        { brick: start.key, ...placed.start },
        { brick: met.key, ...placed.end },
        writeRelation(made.relation),
      ),
      startHead: made.startHead,
      endHead: made.endHead,
    };
    const changes: EditChange[] = [{ op: 'create', kind: 'arrow', ref, arrow }];

    // The foreign key typed as its key, in the same step
    if (made.startTable) {
      changes.unshift(this.world.tableEdit(start.key, made.startTable));
    }

    if (this.world.apply(changes)) {
      this.world.made(ref);
    }
  }

  // An anchor on a table's row for an arrow's end near the pointer: the side nearer it, at the
  // row's middle (the key's row off the rows); undefined for a brick that is not a table
  private rowAnchor(met: ToolBrick, x: number, y: number): Anchor | undefined {
    if (!this.world.database()) {
      return undefined;
    }

    const table = this.tableOf(met.key);

    if (!table) {
      return undefined;
    }

    const { fields } = table;
    const row = rowUnder(fields, table.table, x, y);
    const column = row?.column ?? keyColumnOf(table.table);

    if (column === undefined) {
      return undefined;
    }

    return {
      side: x >= fields.x + fields.width / 2 ? SIDE_E : SIDE_W,
      at: columnAt(table.table, column, fields.height),
    };
  }

  // The table under a board point
  private tableAt(x: number, y: number): Met | undefined {
    const key = this.world.brickAt(x, y);
    return key === undefined ? undefined : this.tableOf(key);
  }

  // A table brick's fields and definition; undefined for a brick that is not a table
  private tableOf(key: string): Met | undefined {
    const fields = this.world.fieldsOf(key);
    const table = fields?.role === ROLE_TABLE ? tableOfText(fields.text) : undefined;
    return fields && table ? { key, fields, table } : undefined;
  }
}

// A relation's arrow between two ends: thin, elbowed, many to one, its definition its text
function relationArrow(
  start: PageArrow['start'],
  end: PageArrow['start'],
  text: string,
): PageArrow {
  return {
    locked: false,
    role: ROLE_RELATION,
    start,
    end,
    width: ARROW_THIN,
    dashed: false,
    startHead: HEAD_ZERO_OR_MANY,
    endHead: HEAD_ONE,
    route: ROUTE_ELBOW,
    bends: [],
    text,
    textSize: ARROW_TEXT_SIZE,
    labelAt: LABEL_MIDDLE,
    color: COLOR_INK,
    groups: [],
  };
}

// Whether the pointer went past the drag threshold from the press
function beyond(from: Point, to: Point): boolean {
  return Math.hypot(to.x - from.x, to.y - from.y) > DRAG_THRESHOLD_PX;
}
