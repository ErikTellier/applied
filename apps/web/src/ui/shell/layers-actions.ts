// What the layers do on the board (docs/specs/layers-and-modes.md, items 25 to 29): a row's object
// found, loaded first when its part of the board is not read yet, selected, outlined, brought in
// view, renamed, hidden, locked, and moved to another place of the list. Every change goes through
// the page's history, one step each. Kept apart from the panel (layers.tsx), and out of the first
// script with it.
import {
  MAX_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  SHAPE_STROKE,
  isDatabaseBlock,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { LAYOUT_NONE, isGraphMode, readingOrder, unpackLayout } from '@applied/contracts/layout';
import { gridPlain } from '@applied/contracts/grid';
import { richPlain } from '@applied/contracts/rich-text';
import type { BrickRow, LayerRow } from '../../api/layers.js';
import type { PageArrow } from '../../board/arrows.js';
import type { EditChange } from '../../board/board-editor.js';
import type { BoardEngine } from '../../board/board-engine.js';
import { contentsIn, isFrame } from '../../board/containers.js';
import { MAX_SELECTED } from '../../board/hit-test.js';
import { spaceOf } from '../../board/insides.js';
import {
  listFrame,
  listGroups,
  ordersBetween,
  slotPlaces,
  type Layers,
  type Placed,
} from './layers-rows.js';

/** What the actions use of the engine (the engine itself fits). */
export type LayersEngine = Pick<
  BoardEngine,
  | 'editor'
  | 'selection'
  | 'history'
  | 'reach'
  | 'zoomToSelection'
  | 'lockedOut'
  | 'level'
  | 'pageBounds'
  | 'database'
>;

/**
 * RowAt
 *
 * Usage:  a row and the list it is in.
 */
export interface RowAt {
  list: string;
  row: LayerRow;
}

/**
 * DropTarget
 *
 * Usage:  where rows dragged go: before the row `index` of a list (its total: after the last), or in
 *         the frame `into`.
 */
export type DropTarget = { list: string; index: number } | { into: BrickRow };

/**
 * Shown
 *
 * Usage:  what a row shows of its object, as the page has it now: a change is seen at once, before it
 *         is saved and the list read again.
 */
export interface Shown {
  name: string;
  text: string;
  hidden: boolean;
  locked: boolean;
  /** Locked by a frame that holds it, not on its own (docs/specs/lock.md). */
  held: boolean;
  /** A prefab's original or a copy's frame (docs/specs/variables-and-prefabs.md), marked by a
   * diamond, full for an original, hollow for a copy. */
  prefab: '' | 'original' | 'copy';
}

// The bricks above a place read to find a free order there, more than any shift goes through
const ORDERS_READ = 4_096;

// How a change names a brick, or an arrow: its id once saved, its reference until then
const target = (key: string): number | string => (key.startsWith('#') ? Number(key.slice(1)) : key);
const arrowTarget = (key: string): number | string =>
  key.startsWith('a#') ? Number(key.slice(2)) : key;

/**
 * LayerActions
 *
 * Usage:  made with the engine; each call takes the rows it is about.
 */
export class LayerActions {
  constructor(private readonly engine: LayersEngine) {}

  /**
   * keysOf
   *
   * Args:    at: a row
   * Returns: the keys of the objects it stands for that the page holds: a group's members, else one
   */
  keysOf({ list, row }: RowAt): string[] {
    const { editor } = this.engine;

    if ('group' in row) {
      const frame = listFrame(list);
      return editor
        .inGroup(row.group)
        .filter((key) => key.startsWith('a') || this.frameIdOf(key) === frame);
    }

    if ('arrow' in row) {
      const key = editor.arrows.byIdOf(row.arrow)?.key;
      return key !== undefined && editor.arrowOf(key) ? [key] : [];
    }

    const key = `#${String(row.id)}`;
    const held = editor.keysOf(key).find((one) => editor.renamed(one) === undefined);
    return held !== undefined && editor.fieldsOf(held) ? [held] : [];
  }

  /**
   * shown
   *
   * Args:    at: a row
   * Returns: what it shows, as the page has its object now, else as the row was read
   */
  shown(at: RowAt): Shown {
    const { row } = at;
    const read: Shown = {
      name: ('name' in row ? row.name : undefined) ?? '',
      text: ('text' in row ? row.text : undefined) ?? '',
      hidden: row.hidden === true,
      locked: row.locked === true,
      held: false,
      prefab: '',
    };
    const held = this.keysOf(at).flatMap((key) => this.fieldsOf(key) ?? []);
    const [first] = held;

    if (!first) {
      return read;
    }

    const locked = held.every((fields) => fields.locked);
    const flags = {
      hidden: held.every((fields) => fields.hidden === true),
      locked,
      held: !locked && this.keysOf(at).every((key) => this.engine.selection.isLocked(key)),
    };

    if ('group' in row) {
      return { ...read, ...flags };
    }

    return {
      ...flags,
      prefab: this.prefabOf(at),
      name: first.name ?? '',
      // An icon's text is its name in the library, read as the server reads it
      text:
        'shape' in row && row.text !== undefined && 'icon' in first
          ? read.text
          : firstLine(first) || (first.text === '' ? '' : read.text),
    };
  }

  // A row's brick as a prefab's: its original's frame, a copy's frame, or neither
  private prefabOf(at: RowAt): Shown['prefab'] {
    const [key] = this.keysOf(at);
    const id = key === undefined ? undefined : this.engine.editor.idOf(key);
    const { prefabs } = this.engine.editor;

    if (id === undefined) {
      return '';
    }

    return prefabs.prefabOf(id) !== undefined ? 'original' : prefabs.isCopyRoot(id) ? 'copy' : '';
  }

  /** Whether every object of a row is selected. */
  isSelected(at: RowAt): boolean {
    const { selected } = this.engine.selection;
    const keys = selected.size === 0 ? [] : this.keysOf(at);
    return keys.length > 0 && keys.every((key) => selected.has(key));
  }

  /**
   * reach
   *
   * Args:    rows: some rows
   * Returns: whether the page holds their objects, the parts of the board they are on read first
   */
  async reach(rows: readonly RowAt[]): Promise<boolean> {
    for (const at of rows) {
      if (this.keysOf(at).length === 0) {
        const { row } = at;

        if ('arrow' in row) {
          return false;
        }

        const [x, y, width, height] = row.box;
        const box = { minX: x, minY: y, maxX: x + width, maxY: y + height };
        const id = 'group' in row ? row.lead : row.id;

        if (!(await this.engine.reach(`#${String(id)}`, box))) {
          return false;
        }
      }
    }

    return true;
  }

  /**
   * select
   *
   * Args:    rows: the rows whose objects become the selection
   * Returns: whether they are: some may not come
   */
  async select(rows: readonly RowAt[]): Promise<boolean> {
    if (!(await this.reach(rows))) {
      return false;
    }

    const lists = new Set(rows.map((at) => at.list));
    const [list] = lists;
    const keys = [...new Set(rows.flatMap((at) => this.keysOf(at)))].slice(0, MAX_SELECTED);
    this.engine.selection.selectRows(
      keys,
      lists.size === 1 && list !== undefined ? listGroups(list) : [],
    );
    return true;
  }

  /**
   * toggle
   *
   * Args:    at: a row
   * Purpose: its objects added to the selection, or taken off when all were in it
   */
  async toggle(at: RowAt): Promise<void> {
    if (!(await this.reach([at]))) {
      return;
    }

    const { selection } = this.engine;
    const keys = this.keysOf(at);
    const off = this.isSelected(at);
    const rest = [...selection.selected].filter((key) => !keys.includes(key));
    selection.selectRows(
      (off ? rest : [...rest, ...keys]).slice(0, MAX_SELECTED),
      listGroups(at.list),
    );
  }

  /** The object of a row outlined on the board, none for undefined. */
  hover(at: RowAt | undefined): void {
    this.engine.selection.hoverRow(at && this.keysOf(at)[0]);
  }

  /** The row's object selected and brought in view. */
  async show(at: RowAt): Promise<void> {
    if (await this.select([at])) {
      this.engine.zoomToSelection();
    }
  }

  /**
   * rename
   *
   * Args:    at: a row, not a group's; name: the name typed, '' to show its text again
   * Purpose: a frame's name is its title (item 26)
   */
  async rename(at: RowAt, name: string): Promise<void> {
    if ('group' in at.row || !(await this.reach([at]))) {
      return;
    }

    const [key] = this.keysOf(at);
    const fields = key === undefined ? undefined : this.fieldsOf(key);

    if (key === undefined || !fields) {
      return;
    }

    const given = name.trim();
    const { database } = this.engine;
    const block = database?.keyOf(key);

    // A table, an enum or a named type has the name of its definition, which its columns and its
    // relations follow (docs/specs/database-diagram.md)
    if (
      database &&
      block !== undefined &&
      (['tables', 'types', 'views'] as const).some((of) => database.model[of].has(block))
    ) {
      if (given !== '') {
        await database.edit((draft) => {
          const table = draft.table(block);
          const type = draft.typeOf(block);
          const view = draft.viewOf(block);
          // The row says "schema.name": what is written before a dot is the schema, which stays as it is
          // when the name alone is written
          const dot = given.indexOf('.');
          const name = given.slice(dot + 1).trim();
          const schema = dot < 0 ? (table ?? type ?? view)?.schema : given.slice(0, dot).trim();

          if (name === '' || schema === undefined) {
            return false;
          }

          if (table && (table.name !== name || table.schema !== schema)) {
            draft.setTable(block, { ...table, name, schema });
          } else if (type && (type.name !== name || type.schema !== schema)) {
            draft.setType(block, { ...type, name, schema });
          } else if (view && (view.name !== name || view.schema !== schema)) {
            draft.setView(block, { ...view, name, schema });
          } else {
            return false;
          }

          return true;
        });
      }

      return;
    }

    if ('shape' in fields && isFrame(fields)) {
      if (given !== fields.text) {
        this.apply([
          { op: 'update', id: target(key), fields: { text: given.slice(0, MAX_TEXT_LENGTH) } },
        ]);
      }
    } else if (given !== (fields.name ?? '')) {
      this.apply([this.update(key, { name: given.slice(0, MAX_NAME_LENGTH) })]);
    }
  }

  /**
   * flag
   *
   * Args:    rows: some rows; which: 'hidden' or 'locked'; on: set or taken off
   * Purpose: every object of theirs hidden, shown, locked or unlocked, one step
   */
  async flag(rows: readonly RowAt[], which: 'hidden' | 'locked', on: boolean): Promise<void> {
    if (!(await this.reach(rows))) {
      return;
    }

    this.apply(
      [...new Set(rows.flatMap((at) => this.keysOf(at)))]
        .filter((key) => (this.fieldsOf(key)?.[which] === true) !== on)
        .map((key) => this.update(key, { [which]: on })),
    );
  }

  /**
   * move
   *
   * Args:    layers: the lists; rows: those dragged, arrows left out; to: where they go
   * Returns: whether something moved
   * Purpose: item 29: the order between the two rows; into a frame, its child; in a layout, that
   *          slot. They do not move on the board but in a layout. One step
   */
  async move(layers: Layers, rows: readonly RowAt[], to: DropTarget): Promise<boolean> {
    const { editor } = this.engine;
    const dragged = rows.filter((at) => !('arrow' in at.row));
    const near = this.neighbours(layers, dragged, to);

    if (
      dragged.length === 0 ||
      !(await this.reach([...dragged, ...[near.before, near.after].flatMap((at) => at ?? [])]))
    ) {
      return false;
    }

    const frameId = 'into' in to ? to.into.id : listFrame(to.list);
    const frame = frameId === undefined ? undefined : this.brickKey(frameId);
    const fields = frame === undefined ? undefined : editor.fieldsOf(frame);

    if (frameId !== undefined && !fields) {
      return false;
    }

    const groups = 'into' in to ? [] : listGroups(to.list);
    const given = dragged.flatMap((at) =>
      this.keysOf(at)
        .filter((key) => !key.startsWith('a'))
        .map((key) => ({ key, left: listGroups(at.list).length })),
    );
    // One whose frame goes too stays in it
    const carried = new Set(
      contentsIn(
        given.map(({ key }) => key),
        editor,
      ),
    );
    const roots = given.filter(({ key }) => !carried.has(key));
    const keys = new Set([
      ...roots.map(({ key }) => key),
      ...contentsIn(
        roots.map(({ key }) => key),
        editor,
      ),
    ]);

    // A frame does not go in itself, and a locked one takes nothing in (docs/specs/lock.md)
    if (
      frame !== undefined &&
      (keys.has(frame) ||
        (this.engine.selection.isLocked(frame) &&
          roots.some(({ key }) => editor.frameOf(key) !== frame)))
    ) {
      return false;
    }

    const changes = new Map<string, Partial<BrickFields>>();
    const change = (key: string, fields: Partial<BrickFields>): void => {
      changes.set(key, { ...changes.get(key), ...fields });
    };

    for (const { key, left } of roots) {
      const own = editor.fieldsOf(key);

      if (own && editor.frameOf(key) !== frame) {
        change(key, {
          parent: frame === undefined ? null : (editor.idOf(frame) ?? frame),
          ...(own.absolute ? { absolute: false } : {}),
        });
      }

      const was = editor.groupsOf(key);
      const now = [...groups, ...was.slice(left)];

      if (was.length !== now.length || was.some((group, i) => group !== now[i])) {
        change(key, { groups: now });
      }
    }

    const mode = fields ? unpackLayout(fields.layout ?? 0).mode : LAYOUT_NONE;

    if (fields && frame !== undefined && mode !== LAYOUT_NONE && !isGraphMode(mode)) {
      this.slots(
        mode,
        frame,
        roots.map(({ key }) => key),
        near.before,
      ).forEach((place, key) => {
        change(key, place);
      });
    } else {
      const floor = fields?.order;
      for (const { key, order } of this.orders([...keys], near, frame, floor, 'into' in to)) {
        change(key, { order });
      }
    }

    return this.apply(
      [...changes].map(([key, now]): EditChange => ({
        op: 'update',
        id: target(key),
        fields: now,
      })),
    );
  }

  // The rows around a drop, those dragged left out: the one it goes before, and the one it follows
  private neighbours(
    layers: Layers,
    dragged: readonly RowAt[],
    to: DropTarget,
  ): { before?: RowAt; after?: RowAt } {
    if ('into' in to) {
      return {};
    }

    const { list } = to;
    const moved = new Set(dragged.map((at) => at.row));
    const find = (from: number, step: number): RowAt | undefined => {
      for (let index = from; index >= 0 && index < layers.totalOf(list); index += step) {
        const row = layers.rowAt(list, index);

        if (!row || !moved.has(row)) {
          return row && { list, row };
        }
      }

      return undefined;
    };
    const before = find(to.index, 1);
    const after = find(to.index - 1, -1);
    return { ...(before ? { before } : {}), ...(after ? { after } : {}) };
  }

  // The orders that put some bricks, what they hold with them, between two rows
  private orders(
    moving: readonly string[],
    { before, after }: { before?: RowAt; after?: RowAt },
    frame: string | undefined,
    floor: number | undefined,
    inFront: boolean,
  ): Placed[] {
    const { editor, selection, level } = this.engine;
    const orderOf = (key: string): number => editor.fieldsOf(key)?.order ?? 0;
    const leadOf = ({ row }: RowAt): string | undefined =>
      'arrow' in row ? undefined : this.brickKey('group' in row ? row.lead : row.id);
    // A brick's own order, or the highest of what it holds that lies under `below`
    const topOf = (key: string, below = Infinity): number =>
      contentsIn([key], editor)
        .filter((one) => !held.has(one))
        .map(orderOf)
        .filter((order) => order < below)
        .reduce((top, order) => Math.max(top, order), orderOf(key));
    const held = new Set(moving);
    const above = after && leadOf(after);
    const under = before && leadOf(before);
    let place: Parameters<typeof ordersBetween>[2];

    if (inFront && frame !== undefined) {
      place = { over: topOf(frame) };
    } else if (under !== undefined) {
      place =
        above === undefined && frame === undefined
          ? { top: editor.orders().top }
          : { over: topOf(under, above === undefined ? Infinity : orderOf(above)) };
    } else if (floor !== undefined) {
      place = { over: floor };
    } else if (above !== undefined) {
      place = { under: orderOf(above) };
    } else {
      return [];
    }

    const span = moving.length + ORDERS_READ;
    const ranks =
      'over' in place
        ? { min: place.over + 1, max: place.over + span }
        : 'under' in place
          ? { min: place.under - span, max: place.under - 1 }
          : undefined;
    const bounds = this.engine.pageBounds();
    const around =
      ranks && bounds
        ? selection
            .meeting(bounds, ranks)
            .filter(
              (met) =>
                !held.has(met.key) &&
                spaceOf({ centerX: met.x, centerY: met.y, scale: 1 }) === level,
            )
            .map((met) => ({ key: met.key, order: met.rank }))
        : [];
    return ordersBetween(
      moving.map((key) => ({ key, order: orderOf(key) })),
      around,
      place,
    );
  }

  // Where bricks go in a frame's layout, before a row or last
  private slots(
    mode: number,
    frame: string,
    roots: readonly string[],
    before: RowAt | undefined,
  ): Map<string, Partial<BrickFields>> {
    const { editor } = this.engine;
    const moved = new Set(roots);
    const laid = editor.childrenOf(frame).flatMap((key, id) => {
      const fields = moved.has(key) ? undefined : editor.fieldsOf(key);
      return fields && !fields.absolute && fields.shape !== SHAPE_STROKE ? [{ ...fields, id }] : [];
    });
    const read = readingOrder(mode, laid).map((i) => laid[i]);
    const key =
      before && !('arrow' in before.row)
        ? this.brickKey('group' in before.row ? before.row.lead : before.row.id)
        : undefined;
    const next = key === undefined ? undefined : editor.fieldsOf(key);
    // Before one the layout leaves where it is, they go first among those it places
    const places = slotPlaces(mode, next?.absolute ? read[0] : next, read.at(-1), roots.length);
    return new Map(
      roots.map((root, i) => [
        root,
        { ...places[i], ...(editor.fieldsOf(root)?.absolute ? { absolute: false } : {}) },
      ]),
    );
  }

  private brickKey(id: number): string | undefined {
    const { editor } = this.engine;
    return editor.keysOf(`#${String(id)}`).find((key) => editor.fieldsOf(key) !== undefined);
  }

  // The id of the frame a brick is in, undefined for none
  private frameIdOf(key: string): number | undefined {
    const { editor } = this.engine;
    const frame = editor.frameOf(key);
    return frame === undefined ? undefined : editor.idOf(frame);
  }

  private fieldsOf(key: string): BrickFields | PageArrow | undefined {
    const { editor } = this.engine;
    return editor.arrowOf(key) ?? editor.fieldsOf(key);
  }

  private update(
    key: string,
    fields: { name?: string; hidden?: boolean; locked?: boolean },
  ): EditChange {
    return this.engine.editor.arrowOf(key)
      ? { op: 'update', kind: 'arrow', id: arrowTarget(key), fields }
      : { op: 'update', id: target(key), fields };
  }

  // The changes made, one step, those of a locked object the server refuses left out
  private apply(changes: readonly EditChange[]): boolean {
    const allowed = changes.filter(
      (change) =>
        (change.op === 'update' && 'locked' in change.fields) || !this.engine.lockedOut(change),
    );

    if (allowed.length === 0 || this.engine.selection.busy) {
      return false;
    }

    try {
      this.engine.history.apply(allowed);
      return true;
    } catch {
      // An object gone meanwhile, or a layout grown out of the board: nothing changed
      return false;
    }
  }
}

// The first line of a brick's or an arrow's text that says something
function firstLine(fields: BrickFields | PageArrow): string {
  // A table's and an enum's name is in their definition (docs/specs/database-diagram.md)
  if ('shape' in fields && isDatabaseBlock(fields.shape)) {
    const { schema, name = '' } = JSON.parse(fields.definition ?? '{}') as {
      schema?: string;
      name?: string;
    };
    return schema ? `${schema}.${name}` : name;
  }

  const text = 'rich' in fields && fields.rich ? richPlain(fields.text) : gridPlain(fields.text);
  return (
    text
      .split('\n')
      .map((line) => line.trim())
      .find((line) => line !== '') ?? ''
  );
}
