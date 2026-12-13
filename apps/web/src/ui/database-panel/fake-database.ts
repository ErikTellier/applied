// A Database page held in memory, behind the DatabaseEditing and DatabaseActions interfaces
// (docs/specs/database-editor.md, "Built in parallel"): the side panel's and the ribbon's tests
// drive it, and the running app shows it with `?fake-database` in development, before the
// engine's own editing is there. It keeps each definition as its canonical text, as a brick
// would, and records every edit, so a test can say how many undo steps a gesture made. Never
// used by the engine.
import {
  readEnum,
  readRelation,
  readTable,
  writeEnum,
  writeRelation,
  writeTable,
  type DatabaseEditing,
  type DatabaseSelection,
  type EnumDef,
  type RelationDef,
  type TableDef,
} from '../../diagrams/database-model.js';
import { inSchema } from '../../diagrams/database-views.js';
import type { DatabaseActions } from './database-actions.js';

/** An object of the fake page: its kind, its text (a definition, a group's name), its colour. */
interface FakeObject {
  kind: 'table' | 'enum' | 'group' | 'relation';
  text: string;
  color: number;
  /** A relation's tables and cardinality. */
  from?: string;
  to?: string;
  cardinality?: string;
  /** A group's tables. */
  tables?: string[];
}

/**
 * FakeDatabase
 *
 * Usage:  the fake page: its editing and actions as the engine would give them, `select` to
 * change the selection as a click on the board would, and `edits`, one line per change made.
 */
export interface FakeDatabase {
  editing: DatabaseEditing;
  actions: DatabaseActions;
  select: (selection: DatabaseSelection) => void;
  edits: string[];
}

const column = (
  id: number,
  name: string,
  type: string,
  more: Partial<TableDef['columns'][number]> = {},
): TableDef['columns'][number] => ({
  id,
  name,
  type,
  pk: false,
  notNull: false,
  unique: false,
  increment: null,
  default: null,
  check: null,
  note: null,
  ...more,
});

/**
 * fakeDatabase
 *
 * Returns: a page with `customers` (#1), `orders` (#2), `order_lines` (#3), the enum
 *          `order_status` (#4), the group `Billing` (#5) around orders and order_lines, and the
 *          relations orders.customer_id → customers.id (#6, N:1) and order_lines.order_id →
 *          orders.id (#7, N:1); nothing selected
 */
export function fakeDatabase(): FakeDatabase {
  const objects = new Map<string, FakeObject>([
    [
      '#1',
      {
        kind: 'table',
        color: 7,
        text: writeTable({
          name: 'customers',
          icon: 'user',
          note: null,
          next: 4,
          columns: [
            column(1, 'id', 'uuid', { pk: true, notNull: true }),
            column(2, 'email', 'text', { notNull: true, unique: true }),
            column(3, 'name', 'text', { notNull: true }),
          ],
        }),
      },
    ],
    [
      '#2',
      {
        kind: 'table',
        color: 6,
        text: writeTable({
          name: 'orders',
          icon: 'shopping-cart',
          note: null,
          next: 5,
          columns: [
            column(1, 'id', 'uuid', { pk: true, notNull: true }),
            column(2, 'customer_id', 'uuid', { notNull: true }),
            column(3, 'status', 'order_status', { notNull: true }),
            column(4, 'total', 'numeric(10,2)', { notNull: true, check: 'total >= 0' }),
          ],
        }),
      },
    ],
    [
      '#3',
      {
        kind: 'table',
        color: 6,
        text: writeTable({
          name: 'order_lines',
          icon: 'list',
          note: null,
          next: 4,
          columns: [
            column(1, 'id', 'integer', { pk: true, notNull: true, increment: 'identity' }),
            column(2, 'order_id', 'uuid', { notNull: true }),
            column(3, 'quantity', 'integer', { notNull: true }),
          ],
        }),
      },
    ],
    [
      '#4',
      {
        kind: 'enum',
        color: 6,
        text: writeEnum({
          name: 'order_status',
          values: [
            { name: 'pending', note: null },
            { name: 'paid', note: 'Money received' },
            { name: 'shipped', note: null },
          ],
        }),
      },
    ],
    ['#5', { kind: 'group', color: 2, text: 'Billing', tables: ['#2', '#3'] }],
    [
      '#6',
      {
        kind: 'relation',
        color: 0,
        from: '#2',
        to: '#1',
        cardinality: 'N:1',
        text: writeRelation({ from: 2, to: 1, onDelete: null, onUpdate: null, name: null }),
      },
    ],
    [
      '#7',
      {
        kind: 'relation',
        color: 0,
        from: '#3',
        to: '#2',
        cardinality: 'N:1',
        text: writeRelation({ from: 2, to: 1, onDelete: 'cascade', onUpdate: null, name: null }),
      },
    ],
  ]);
  let selection: DatabaseSelection = { kind: 'none' };
  let next = 8;
  const listeners = new Set<() => void>();
  const edits: string[] = [];
  const changed = (edit?: string): void => {
    if (edit !== undefined) {
      edits.push(edit);
    }

    for (const listener of [...listeners]) {
      listener();
    }
  };
  const of = (kind: FakeObject['kind']): [string, FakeObject][] =>
    [...objects].filter(([, object]) => object.kind === kind);
  const set = (key: string, patch: Partial<FakeObject>, edit: string): void => {
    const object = objects.get(key);

    if (object) {
      objects.set(key, { ...object, ...patch });
      changed(edit);
    }
  };
  const groupOf = (table: string): string | undefined =>
    of('group').find(([, group]) => group.tables?.includes(table))?.[0];

  const editing: DatabaseEditing = {
    selection: () => selection,
    watch: (listener) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
    table: (key) =>
      objects.get(key)?.kind === 'table' ? readTable(objects.get(key)?.text ?? '') : undefined,
    enumeration: (key) =>
      objects.get(key)?.kind === 'enum' ? readEnum(objects.get(key)?.text ?? '') : undefined,
    relation: (key) =>
      objects.get(key)?.kind === 'relation'
        ? readRelation(objects.get(key)?.text ?? '')
        : undefined,
    colorOf: (key) => objects.get(key)?.color,
    relationEnds: (key) => {
      const object = objects.get(key);

      return object?.kind === 'relation'
        ? { from: object.from ?? '', to: object.to ?? '', cardinality: object.cardinality ?? '' }
        : undefined;
    },
    tables: () =>
      of('table').map(([key, object]) => ({ key, name: readTable(object.text)?.name ?? '' })),
    enums: () =>
      of('enum').map(([key, object]) => {
        const definition = readEnum(object.text);

        return {
          key,
          name: definition?.name ?? '',
          values: definition?.values.map((value) => value.name) ?? [],
        };
      }),
    // The fake page holds no views (docs/specs/database-schemas-views.md): their panel is tested
    // on the engine's own editing, end to end.
    view: () => undefined,
    views: () => [],
    objects: () => [
      ...of('table').map(([key, object]) => {
        const definition = readTable(object.text);

        return {
          key,
          kind: 'table' as const,
          name: definition?.name ?? '',
          ...(definition?.schema === undefined ? {} : { schema: definition.schema }),
        };
      }),
      ...of('enum').map(([key, object]) => {
        const definition = readEnum(object.text);

        return {
          key,
          kind: 'enum' as const,
          name: definition?.name ?? '',
          ...(definition?.schema === undefined ? {} : { schema: definition.schema }),
        };
      }),
    ],
    schemas: () =>
      [
        ...new Set(
          editing
            .objects()
            .map((object) => object.schema)
            .filter((schema): schema is string => schema !== undefined),
        ),
      ].sort(),
    readLink: () => undefined,
    readObject: () => undefined,
    setView: (key: string) => {
      changed(`setView ${key}`);
    },
    setSchema: (keys, schema) => {
      for (const key of keys) {
        const object = objects.get(key);
        const table = object?.kind === 'table' ? readTable(object.text) : undefined;
        const enumeration = object?.kind === 'enum' ? readEnum(object.text) : undefined;

        if (object && table) {
          objects.set(key, { ...object, text: writeTable(inSchema(table, schema)) });
        } else if (object && enumeration) {
          objects.set(key, { ...object, text: writeEnum(inSchema(enumeration, schema)) });
        }
      }

      changed(`setSchema ${keys.join(',')}`);
    },
    setTable: (key: string, table: TableDef) => {
      set(key, { text: writeTable(table) }, `setTable ${key}`);
    },
    setEnum: (key: string, enumeration: EnumDef) => {
      set(key, { text: writeEnum(enumeration) }, `setEnum ${key}`);
    },
    setRelation: (key: string, relation: RelationDef, cardinality?: string) => {
      set(
        key,
        {
          text: writeRelation(relation),
          ...(cardinality === undefined ? {} : { cardinality }),
        },
        `setRelation ${key}`,
      );
    },
    setColor: (key, color) => {
      set(key, { color }, `setColor ${key}`);
    },
    selectColumns: (table, ids) => {
      selection =
        ids.length === 0
          ? { kind: 'tables', keys: [table] }
          : { kind: 'columns', table, ids: [...ids] };
      changed();
    },
    selectPart: (table, kind, id) => {
      selection =
        kind === undefined || id === undefined
          ? { kind: 'tables', keys: [table] }
          : kind === 'index'
            ? { kind: 'index', table, id }
            : { kind: 'check', table, id };
      changed();
    },
    deleteSelection: () => {
      const keys =
        selection.kind === 'tables'
          ? selection.keys
          : selection.kind === 'enum' || selection.kind === 'group' || selection.kind === 'relation'
            ? [selection.key]
            : [];

      if (selection.kind === 'columns') {
        const table = editing.table(selection.table);
        const object = objects.get(selection.table);

        if (table && object) {
          const removed = new Set(selection.ids);
          objects.set(selection.table, {
            ...object,
            text: writeTable({
              ...table,
              columns: table.columns.filter((item) => !removed.has(item.id)),
            }),
          });
        }

        selection = { kind: 'tables', keys: [selection.table] };
      } else {
        for (const key of keys) {
          objects.delete(key);
        }

        selection = { kind: 'none' };
      }

      changed('deleteSelection');
    },
    // Its keys are `#id`, an object's id the number in it (docs/specs/database-design-checks.md)
    keyOfId: (id, arrow) => {
      const key = `#${String(id)}`;
      const kind = objects.get(key)?.kind;

      return kind === undefined || (kind === 'relation') !== arrow ? undefined : key;
    },
    deleteRelation: (key) => {
      if (objects.get(key)?.kind === 'relation') {
        objects.delete(key);
        changed(`deleteRelation ${key}`);
      }
    },
  };

  const actions: DatabaseActions = {
    duplicate: () => {
      changed('duplicate');
    },
    group: () => {
      if (selection.kind === 'tables') {
        const key = `#${String(next++)}`;
        objects.set(key, { kind: 'group', color: 2, text: 'group_1', tables: [...selection.keys] });
        selection = { kind: 'group', key };
        changed('group');
      }
    },
    ungroup: (group) => {
      objects.delete(group);
      selection = { kind: 'none' };
      changed(`ungroup ${group}`);
    },
    arrangeGroup: (group) => {
      changed(`arrangeGroup ${group}`);
    },
    groups: () => of('group').map(([key, object]) => ({ key, name: object.text })),
    groupOf,
    joinGroup: (table, group) => {
      for (const [key, object] of of('group')) {
        objects.set(key, {
          ...object,
          tables: object.tables?.filter((item) => item !== table) ?? [],
        });
      }

      const target = group === 'new' ? `#${String(next++)}` : group;

      if (group === 'new' && target !== null) {
        objects.set(target, { kind: 'group', color: 2, text: 'group_1', tables: [] });
      }

      const joined = target === null ? undefined : objects.get(target);

      if (target !== null && joined) {
        objects.set(target, { ...joined, tables: [...(joined.tables ?? []), table] });
      }

      changed(`joinGroup ${table} ${String(group)}`);
    },
    groupName: (group) => objects.get(group)?.text ?? '',
    groupTables: (group) => objects.get(group)?.tables ?? [],
    renameGroup: (group, name) => {
      set(group, { text: name }, `renameGroup ${group}`);
    },
    swapRelation: (key) => {
      const object = objects.get(key);

      if (object?.kind === 'relation') {
        const relation = readRelation(object.text);
        const turned: Record<string, string> = { '1:N': 'N:1', 'N:1': '1:N' };
        set(
          key,
          {
            from: object.to ?? '',
            to: object.from ?? '',
            cardinality: turned[object.cardinality ?? ''] ?? object.cardinality ?? '',
            text: writeRelation({ ...relation, from: relation.to, to: relation.from }),
          },
          `swapRelation ${key}`,
        );
      }
    },
    makeJoinTable: (key) => {
      changed(`makeJoinTable ${key}`);
    },
  };

  return {
    editing,
    actions,
    select: (next_) => {
      selection = next_;
      changed();
    },
    edits,
  };
}
