// A page's database being changed (docs/specs/database-diagram.md): a draft is opened over the model,
// told what to become with the definitions the edits give (table-edits.ts), then read as the changes of
// bricks and arrows that make it so, for one step of the history. Whatever was asked, what it gives
// holds together: a block has the size its definition calls for, a relation ends on its columns' rows and
// goes with them, a column typed with an enum follows its name, as a view does that of a table it reads and a
// trigger that of its function. Pure: no board, no server.
//
// The server does the same for the agents (Model, crates/applied-server/src/agents/database.rs).
import { ORDER_TOP, SHAPE_ENUM, SHAPE_TABLE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  drawnPair,
  holdsOnce,
  linkingColumn,
  renamedFunction,
  renamedWord,
  writeDefinition,
  type BlockDef,
  type ColumnDef,
  type ColumnPair,
  type TypeDef,
  type GroupDef,
  type Named,
  type PageDef,
  type RelationDef,
  type RightDef,
  type TriggerDef,
  type TableDef,
  type ViewDef,
} from '@applied/contracts/database';
import { relationEnds, type TableLayout } from '@applied/contracts/database-layout';
import type { PageArrangement } from '../api/database.js';
import type { PageArrow } from '../board/arrows.js';
import type { EditChange } from '../board/board-editor.js';
import type { Point } from '../board/camera.js';
import { keyOf } from '../board/live-layer.js';
import { recalledRights } from './behaviour-edits.js';
import {
  layoutOf,
  linkedColumns,
  sizeOf,
  type Block,
  type DatabaseModel,
  type Relation,
} from './model.js';
import { endOn, relationArrow, relationLook } from './relations.js';
import { freeName, sameName } from './table-edits.js';

// The colour of a table and of an enum when none is chosen: blue, and violet
const TABLE_COLOR = 2;
const ENUM_COLOR = 7;

// The colours that have a tint of their own among the fills, numbered as they are
const THEME_COLORS = 8;

// The room kept between a group's frame and a table that grows in it
const GROUP_MARGIN = 20;

// Two places closer than this are the same: the board keeps 1/32 of a unit
const SAME = 1 / 64;

/** An end of a relation as it is asked for: a table, and its column when the hand was on one. */
export interface Joined {
  table: string;
  column?: number | undefined;
}

// A block of the draft: what it was, undefined for one just made
interface Drafted<D> {
  was: Block<D> | undefined;
  now: Block<D>;
}

const drafted = <D>(blocks: ReadonlyMap<string, Block<D>>): Map<string, Drafted<D>> =>
  new Map([...blocks].map(([key, block]) => [key, { was: block, now: block }]));

/**
 * blockBrick
 *
 * Args:    def: a table, an enum, a named type or a view; at: its place and its size; color: its header's
 * Returns: the brick that is one, on top of the board: all it says is in its definition
 */
function blockBrick(
  def: BlockDef,
  at: { x: number; y: number; width: number; height: number },
  color: number,
): BrickFields {
  return {
    x: at.x,
    y: at.y,
    width: at.width,
    height: at.height,
    fill: 0,
    border: 0,
    dashed: false,
    text: '',
    textSize: 0,
    align: 0,
    shape: def.kind === 'table' ? SHAPE_TABLE : SHAPE_ENUM,
    handSized: true,
    color,
    points: '',
    order: ORDER_TOP,
    groups: [],
    angle: 0,
    locked: false,
    image: '',
    definition: writeDefinition(def),
  };
}

/**
 * DatabaseDraft
 *
 * Usage:  `new DatabaseDraft(model, ref)`, any number of its edits, then changes(). What an edit is
 *         given is read from the draft itself (table(), typeOf(), relations), so that several in a row
 *         see each other.
 */
export class DatabaseDraft {
  private readonly tables: Map<string, Drafted<TableDef>>;
  private readonly types: Map<string, Drafted<TypeDef>>;
  private readonly views: Map<string, Drafted<ViewDef>>;
  private readonly groups: Map<string, Drafted<GroupDef>>;
  private held: PageDef;
  // What the page's relations were, and are; a relation left out is deleted
  private readonly links: Map<string, Relation>;
  // The tables whose relations' ends are set again though nothing else of them changed
  private readonly shaken = new Set<string>();
  // The groups given another name
  private readonly names = new Map<string, string>();
  // The blocks deleted, by key
  private readonly deleted = new Set<string>();

  /**
   * Args:    model: the page's database; ref: gives a reference of the page, for what is made
   */
  constructor(
    private readonly model: DatabaseModel,
    private readonly ref: () => string,
  ) {
    this.tables = drafted(model.tables);
    this.types = drafted(model.types);
    this.views = drafted(model.views);
    this.groups = drafted(model.groups);
    this.held = model.page;
    this.links = new Map(model.relations);
  }

  /** A table's definition as the draft has it now, undefined when there is none of this key. */
  table(key: string): TableDef | undefined {
    return this.tables.get(key)?.now.def;
  }

  /** An enum's or a named type's, the same way. */
  typeOf(key: string): TypeDef | undefined {
    return this.types.get(key)?.now.def;
  }

  /** A view's, the same way. */
  viewOf(key: string): ViewDef | undefined {
    return this.views.get(key)?.now.def;
  }

  /** What the page holds that is no block, as the draft has it now. */
  get page(): PageDef {
    return this.held;
  }

  /** The relations as the draft has them now, by key. */
  get relations(): ReadonlyMap<string, Relation> {
    return this.links;
  }

  /** The names of the page's tables and views in a schema, named in one place, and of its enums and named types together (a column's
   * type is one word for both), for a new one's to be free (freeName). */
  tableNames(schema = ''): string[] {
    return [...namesIn(this.tables, schema), ...namesIn(this.views, schema)];
  }

  typeNames(schema = ''): string[] {
    return namesIn(this.types, schema);
  }

  /**
   * addTable, addType, addView
   *
   * Args:    def: what it is; at: its top left corner; color: its header's
   * Returns: its key, the reference it is made by
   */
  addTable(def: TableDef, at: Point, color = TABLE_COLOR): string {
    return this.add(this.tables, def, at, color);
  }

  addType(def: TypeDef, at: Point, color = ENUM_COLOR): string {
    return this.add(this.types, def, at, color);
  }

  addView(def: ViewDef, at: Point, color = TABLE_COLOR): string {
    return this.add(this.views, def, at, color);
  }

  /**
   * setTable
   *
   * Args:    key: a table's; def: what it becomes, as an edit gives it
   * Purpose: the views that read it follow its name. The relations of the columns it no longer has are deleted, the others stay on theirs. One
   *          of several pairs goes whole, as the database drops the constraint: what is left of it would
   *          say something else
   */
  setTable(key: string, def: TableDef): void {
    this.recall(key, () => {
      this.set(this.tables, key, { def });
    });
    const columns = new Set(def.columns.map(({ id }) => id));

    for (const [link, { from, to, def: ends }] of [...this.links]) {
      if (
        ends.pairs.some(
          ([pointing, pointed]) =>
            (from === key && !columns.has(pointing)) || (to === key && !columns.has(pointed)),
        )
      ) {
        this.unrelate(link);
      }
    }
  }

  /** A view changed; those that read it follow its name. */
  setView(key: string, def: ViewDef): void {
    this.recall(key, () => {
      this.set(this.views, key, { def });
    });
  }

  // A table or a view changed: the views that read it name it as it is called by then
  private recall(key: string, change: () => void): void {
    const called = (): Named[] =>
      [...this.tables.values(), ...this.views.values()].map(({ now }) => now.def);
    const at = [...this.tables.keys(), ...this.views.keys()].indexOf(key);
    const before = called();
    change();
    const after = called();
    const [was, now] = [before[at], after[at]];

    if (!was || !now || (was.name === now.name && was.schema === now.schema)) {
      return;
    }

    for (const [view, { now: block }] of this.views) {
      const reads = block.def.reads.map((word) => renamedWord(word, at, before, after) ?? word);

      if (reads.some((word, i) => word !== block.def.reads[i])) {
        this.set(this.views, view, { def: { ...block.def, reads: [...new Set(reads)] } });
      }
    }
  }

  /**
   * setPage
   *
   * Args:    page: what it holds that is no block, as an edit gives it (behaviour-edits.ts)
   * Purpose: what names a role or a function called otherwise follows it: the rights and the rules on the rows,
   *          the triggers
   */
  setPage(page: PageDef): void {
    const { roles, functions } = this.held;
    this.held = page;

    for (const { id, name } of page.roles) {
      const was = roles.find((role) => role.id === id)?.name;

      if (was !== undefined && was !== name) {
        this.recallRole(was, name);
      }
    }

    functions.forEach((was, at) => {
      const now = page.functions.find(({ id }) => id === was.id);

      if (now && (was.name !== now.name || was.schema !== now.schema || was.takes !== now.takes)) {
        const after = functions.map((one) => (one === was ? now : one));

        const called = <D extends { triggers: TriggerDef[] }>(def: D): D => {
          const triggers = def.triggers.map((trigger) => {
            const word = renamedFunction(trigger.function, at, functions, after);
            return word === null || word === trigger.function
              ? trigger
              : { ...trigger, function: word };
          });

          return triggers.some((trigger, i) => trigger !== def.triggers[i])
            ? { ...def, triggers }
            : def;
        };

        for (const [key, { now: block }] of this.tables) {
          const def = called(block.def);

          if (def !== block.def) {
            this.set(this.tables, key, { def });
          }
        }

        for (const [key, { now: block }] of this.views) {
          const def = called(block.def);

          if (def !== block.def) {
            this.set(this.views, key, { def });
          }
        }
      }
    });
  }

  private recallRole(was: string, name: string): void {
    const recalled = <A extends string, H extends { rights: RightDef<A>[] }>(held: H): H => {
      const rights = recalledRights(held.rights, was, name);
      return rights === held.rights ? held : { ...held, rights };
    };

    for (const [key, { now }] of this.tables) {
      const policies = now.def.policies.map((policy) =>
        policy.roles.some((role) => sameName(role, was))
          ? {
              ...policy,
              roles: [...new Set(policy.roles.map((role) => (sameName(role, was) ? name : role)))],
            }
          : policy,
      );
      const def = recalled(
        policies.some((policy, i) => policy !== now.def.policies[i])
          ? { ...now.def, policies }
          : now.def,
      );

      if (def !== now.def) {
        this.set(this.tables, key, { def });
      }
    }

    for (const [key, { now }] of this.views) {
      const def = recalled(now.def);

      if (def !== now.def) {
        this.set(this.views, key, { def });
      }
    }

    this.held = {
      ...this.held,
      functions: this.held.functions.map((one) => recalled(one)),
      schemas: this.held.schemas.map((one) => recalled(one)),
    };
  }

  /**
   * setType
   *
   * Args:    key: an enum's or a named type's; def: what it becomes
   * Purpose: the columns, and the named types, of its type follow it when its name or its schema changes
   */
  setType(key: string, def: TypeDef): void {
    const at = [...this.types.keys()].indexOf(key);
    const before = this.called();
    this.set(this.types, key, { def });
    const after = this.called();
    const was = before[at];

    if (!was || (was.name === def.name && was.schema === def.schema)) {
      return;
    }

    const renamed = <T extends { type: string }>(typed: T): T => {
      const type = renamedWord(typed.type, at, before, after);
      return type === null || type === typed.type ? typed : { ...typed, type };
    };

    for (const [table, { now }] of this.tables) {
      const columns = now.def.columns.map(renamed);

      if (columns.some((column, i) => column !== now.def.columns[i])) {
        this.set(this.tables, table, { def: { ...now.def, columns } });
      }
    }

    for (const [type, { now }] of this.types) {
      const next = now.def.kind === 'type' ? renamed(now.def) : now.def;

      if (next !== now.def) {
        this.set(this.types, type, { def: next });
      }
    }
  }

  /** A group's definition as the draft has it now. */
  group(key: string): GroupDef | undefined {
    return this.groups.get(key)?.now.def;
  }

  /** What a group is for, its state and its name; its colour and its box are place()'s. */
  setGroup(key: string, def: GroupDef, name?: string): void {
    this.set(this.groups, key, { def });

    if (name !== undefined) {
      this.names.set(key, name);
    }
  }

  /** A block's place or colour changed; a group's box too, the others having the size of what they say. */
  place(
    key: string,
    to: Partial<Pick<Block<unknown>, 'x' | 'y' | 'width' | 'height' | 'color'>>,
  ): void {
    const block = { ...to };
    delete block.width;
    delete block.height;
    this.set(this.tables, key, block);
    this.set(this.types, key, block);
    this.set(this.views, key, block);
    this.set(this.groups, key, to);
  }

  /**
   * arrange
   *
   * Args:    to: where the server puts each block, a group's free objects too, and each group's frame
   * Purpose: item 15: all of it placed, the relations choosing their sides again
   */
  arrange(to: PageArrangement): void {
    for (const at of to.groups) {
      this.place(keyOf(at.id), { x: at.x, y: at.y, width: at.width, height: at.height });
    }

    for (const at of to.blocks) {
      const key = keyOf(at.id);

      if (this.tables.has(key) || this.types.has(key) || this.views.has(key)) {
        this.place(key, { x: at.x, y: at.y });
      } else {
        this.free.set(key, at);
      }
    }
  }

  /** The page's other objects moved with their group, each with its box as it was. */
  readonly free = new Map<string, PageArrangement['blocks'][number]>();

  /** A table, an enum or a view deleted, with the relations of a table; the columns typed with an enum keep the
   * word. */
  remove(key: string): void {
    if (this.tables.delete(key) || this.types.delete(key) || this.views.delete(key)) {
      this.deleted.add(key);

      for (const [link, { from, to }] of [...this.links]) {
        if (from === key || to === key) {
          this.unrelate(link);
        }
      }
    }
  }

  /**
   * relate
   *
   * Args:    from: the end that points; to: the one pointed at; given: what more is known of it
   * Returns: its key; that of the one there is between the same columns; undefined when it cannot be: a
   *          table without a primary key to go to, a column to itself
   * Purpose: item 11. Onto a table, it goes to its primary key, whole: of several columns, the relation
   *          has as many pairs. From a table, it makes the column that points (`customer_id`, of the
   *          key's type); a column without a type yet takes the key's. Many rows point at one, unless the
   *          columns that point hold their values once
   */
  relate(
    from: Joined,
    to: Joined,
    given: Partial<Omit<RelationDef, 'kind' | 'pairs'>> = {},
  ): string | undefined {
    const target = this.table(to.table);
    const keys =
      target?.columns.filter(({ id, key }) => (to.column === undefined ? key : id === to.column)) ??
      [];
    let source = this.table(from.table);

    if (
      !source ||
      !target ||
      keys.length === 0 ||
      (from.column !== undefined && !source.columns.some(({ id }) => id === from.column))
    ) {
      return undefined;
    }

    // Of a key of several columns, those the table that points has by the same name are the ones shared
    // (a tenant); the others are made, or the first of them is the column the hand was on
    const shared: ColumnPair[] = [];
    const own: ColumnPair[] = [];
    const named = (key: ColumnDef): ColumnDef | undefined =>
      keys.length === 1 || sameName(key.name, 'id')
        ? undefined
        : source?.columns.find(({ id, name }) => id !== from.column && sameName(name, key.name));
    const held =
      from.column === undefined ? undefined : (keys.find((key) => !named(key)) ?? keys[0]);

    for (const key of keys) {
      const known = key === held ? undefined : named(key);

      if (key === held && from.column !== undefined) {
        own.push([from.column, key.id]);
      } else if (known) {
        shared.push([known.id, key.id]);
      } else {
        const taken: string[] = source.columns.map(({ name }) => name);
        const link = linkingColumn(target, key, taken);
        const name: string =
          keys.length === 1 || sameName(key.name, 'id') ? link.name : freeName(key.name, taken);
        own.push([source.next, key.id]);
        source = {
          ...source,
          next: source.next + 1,
          columns: [...source.columns, { ...link, name, id: source.next }],
        };
      }
    }

    // The line is drawn at the last pair (drawnPair): one of the relation's own
    const pairs = [...shared, ...own];

    if (from.table === to.table && pairs.every(([pointing, pointed]) => pointing === pointed)) {
      return undefined;
    }

    const same = (def: RelationDef): boolean =>
      def.pairs.length === pairs.length &&
      def.pairs.every(([a, b]) => pairs.some(([c, d]) => a === c && b === d));

    for (const [other, link] of this.links) {
      if (link.from === from.table && link.to === to.table && same(link.def)) {
        return other;
      }
    }

    const typed = source.columns.map((column) => {
      const pointed = pairs.find(([pointing]) => pointing === column.id)?.[1];
      const key = column.type === '' && keys.find(({ id }) => id === pointed);
      const { type, size } = key ? linkingColumn(target, key, []) : column;

      return key ? { ...column, type, size } : column;
    });

    if (
      source !== this.table(from.table) ||
      typed.some((column, i) => column !== source?.columns[i])
    ) {
      source = { ...source, columns: typed };
      this.setTable(from.table, source);
    }

    const once = holdsOnce(
      source,
      pairs.map(([pointing]) => pointing),
    );
    const made = `a:${this.ref()}`;
    this.links.set(made, {
      key: made,
      from: from.table,
      to: to.table,
      locked: false,
      def: {
        kind: 'relation',
        fromEnd: once ? 'one' : 'many',
        toEnd: 'one',
        onDelete: '',
        unenforced: false,
        name: '',
        purpose: '',
        state: 'inPlace',
        ...given,
        ...(given.unenforced === true ? { onDelete: '' } : {}),
        pairs,
      },
    });

    return made;
  }

  /** What a relation says changed: its pairs of columns, its counts, what a deletion does, its purpose, its state; one that
   * is not enforced has no onDelete. */
  setRelation(key: string, fields: Partial<Omit<RelationDef, 'kind'>>): void {
    const link = this.links.get(key);

    if (link) {
      const def = { ...link.def, ...fields };
      this.links.set(key, { ...link, def: def.unenforced ? { ...def, onDelete: '' } : def });
    }
  }

  /** A relation deleted; its columns stay. */
  unrelate(key: string): void {
    this.links.delete(key);
  }

  /** A table's relations told to choose their sides again: it was moved by other means than place(). */
  settle(key: string): void {
    this.shaken.add(key);
  }

  /**
   * changes
   *
   * Returns: the changes of bricks and arrows that make the page as the draft is, [] when it already is;
   *          undefined when one would change a locked block, which nothing does
   *          (docs/specs/lock.md): its size and its relations' ends alone are set around the lock
   */
  changes(): EditChange[] | undefined {
    const { level } = this.model;
    const linked = linkedColumns(this.links.values());
    const layouts = new Map<string, TableLayout>();
    const shaken = new Set(this.shaken);
    const before: EditChange[] = [];
    const blocks: EditChange[] = [];

    // The relations deleted first, so that no table goes with one still on it
    for (const [key, { locked }] of this.model.relations) {
      if (!this.links.has(key)) {
        before.push(...(locked ? [arrowUpdate(key, { locked: false })] : []), {
          op: 'delete',
          kind: 'arrow',
          id: key,
        });
      }
    }

    this.holdMembers(linked);

    for (const [key, { was, now }] of [
      ...this.tables,
      ...this.types,
      ...this.views,
      ...this.groups,
    ]) {
      const { def } = now;
      const size = def.kind === 'group' ? now : sizeOf(def, level, linked.get(key));
      const at = { x: now.x, y: now.y, width: size.width, height: size.height };

      if (def.kind === 'table') {
        layouts.set(key, layoutOf(def, level, linked.get(key)));
      }

      if (!was) {
        if (def.kind !== 'group') {
          blocks.push({ op: 'create', ref: key, brick: blockBrick(def, at, now.color) });
        }

        shaken.add(key);
        continue;
      }

      const fields = brickDifference(was, now, at);
      const name = this.names.get(key);

      if (name !== undefined && name !== this.model.groups.get(key)?.name) {
        fields.text = name;
      }

      if (Object.keys(fields).length === 0) {
        continue;
      }

      const sized = Object.keys(fields).every((field) => field === 'width' || field === 'height');

      if (was.locked && !sized) {
        return undefined;
      }

      shaken.add(key);
      blocks.push(
        ...(was.locked
          ? [
              { op: 'update', id: key, fields: { locked: false } } as const,
              { op: 'update', id: key, fields } as const,
              { op: 'update', id: key, fields: { locked: true } } as const,
            ]
          : [{ op: 'update', id: key, fields } as const]),
      );
    }

    for (const [key, { x, y }] of this.free) {
      blocks.push({ op: 'update', id: key, fields: { x, y } });
    }

    const arrows: EditChange[] = [];

    for (const link of this.links.values()) {
      const [from, to] = [this.tables.get(link.from)?.now, this.tables.get(link.to)?.now];
      const [fromLayout, toLayout] = [layouts.get(link.from), layouts.get(link.to)];

      if (!from || !to || !fromLayout || !toLayout) {
        continue;
      }

      const was = this.model.relations.get(link.key);
      const told = was?.def !== link.def;

      if (!told && !shaken.has(link.from) && !shaken.has(link.to)) {
        continue;
      }

      const [pointing, pointed] = drawnPair(link.def);
      const { start, end } = relationEnds(
        { x: from.x, y: from.y, layout: fromLayout, column: pointing },
        { x: to.x, y: to.y, layout: toLayout, column: pointed },
      );
      const ends = { start: endOn(link.from, start), end: endOn(link.to, end) };

      if (!was) {
        arrows.push({
          op: 'create',
          kind: 'arrow',
          ref: link.key,
          arrow: relationArrow(link.def, ends.start, ends.end),
        });
        continue;
      }

      const fields = { ...ends, ...(told ? relationLook(link.def) : {}) };
      arrows.push(
        ...(was.locked
          ? [
              arrowUpdate(link.key, { locked: false }),
              arrowUpdate(link.key, fields),
              arrowUpdate(link.key, { locked: true }),
            ]
          : [arrowUpdate(link.key, fields)]),
      );
    }

    for (const key of this.deleted) {
      const was =
        this.model.tables.get(key) ?? this.model.types.get(key) ?? this.model.views.get(key);

      if (was?.locked === true) {
        return undefined;
      }

      if (was) {
        arrows.push({ op: 'delete', id: key });
      }
    }

    return [...before, ...blocks, ...arrows];
  }

  // A group whose table grew, its frame made to hold it still: the person's own room around it is kept
  private holdMembers(linked: ReadonlyMap<string, ReadonlySet<number>>): void {
    for (const [key, { was, now }] of [...this.tables, ...this.types, ...this.views]) {
      const group = now.parent === undefined ? undefined : this.groups.get(now.parent);

      if (!was || !group || group.now.locked || now.def === was.def) {
        continue;
      }

      const size = sizeOf(now.def, this.model.level, linked.get(key));
      const { x, y, width, height } = group.now;
      const held = was.x >= x && was.y >= y && was.x < x + width && was.y < y + height;
      const right = now.x + size.width + GROUP_MARGIN;
      const bottom = now.y + size.height + GROUP_MARGIN;

      if (
        held &&
        ((size.width > was.width && right > x + width) ||
          (size.height > was.height && bottom > y + height))
      ) {
        this.set(this.groups, now.parent ?? key, {
          width: Math.max(width, right - x),
          height: Math.max(height, bottom - y),
        });
      }
    }
  }

  // What the enums and the named types are called, in the order of their map
  private called(): Named[] {
    return [...this.types.values()].map(({ now }) => now.def);
  }

  private add<D extends BlockDef>(
    blocks: Map<string, Drafted<D>>,
    def: D,
    { x, y }: Point,
    color: number,
  ): string {
    const key = this.ref();
    const now = { key, x, y, width: 0, height: 0, color, parent: undefined, locked: false, def };
    blocks.set(key, { was: undefined, now });

    return key;
  }

  private set<D>(
    blocks: Map<string, Drafted<D>>,
    key: string,
    fields: Partial<Pick<Block<D>, 'x' | 'y' | 'width' | 'height' | 'color' | 'def'>>,
  ): void {
    const block = blocks.get(key);

    if (block) {
      block.now = { ...block.now, ...fields };
    }
  }
}

const namesIn = (blocks: ReadonlyMap<string, Drafted<BlockDef>>, schema: string): string[] =>
  [...blocks.values()]
    .filter(({ now }) => sameName(now.def.schema, schema))
    .map(({ now }) => now.def.name);

const arrowUpdate = (id: string, fields: Partial<PageArrow>): EditChange => ({
  op: 'update',
  kind: 'arrow',
  id,
  fields,
});

// What a block's brick changes in, `at` where it is and the size it takes
function brickDifference(
  was: Block<BlockDef | GroupDef>,
  now: Block<BlockDef | GroupDef>,
  at: { x: number; y: number; width: number; height: number },
): Partial<BrickFields> {
  const fields: Partial<BrickFields> = {};

  for (const side of ['x', 'y', 'width', 'height'] as const) {
    if (Math.abs(was[side] - at[side]) >= SAME) {
      fields[side] = at[side];
    }
  }

  if (now.color !== was.color) {
    fields.color = now.color;

    // A group's tint is its colour's own, the fills and the colours being in the same order
    if (now.def.kind === 'group') {
      fields.fill = now.color < THEME_COLORS ? now.color : 0;
    }
  }

  if (now.def !== was.def) {
    const definition = writeDefinition(now.def);

    if (definition !== writeDefinition(was.def)) {
      fields.definition = definition;

      // A group planned is outlined in dashes, as a table is
      if (now.def.kind === 'group' && now.def.state !== was.def.state) {
        fields.dashed = now.def.state === 'planned';
      }
    }
  }

  return fields;
}
