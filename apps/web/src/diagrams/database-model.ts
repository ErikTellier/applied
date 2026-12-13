// A Database page's objects as data (docs/specs/database-editor.md): a table, an enum and a
// relation are each one brick or arrow whose text is its definition, a JSON object written in one
// canonical form (keys in a fixed order, no spaces), so it saves, undoes, copies and travels as any
// text. This file reads and writes those definitions and makes the pure edits on them (add, change,
// move and remove columns, an enum's values), shared by the engine, the side panel, the keys and
// the tests. The server reads the same forms (crates/applied-server/src/diagram_rules/model.rs);
// the shared fixtures (packages/contracts/fixtures/database-definitions.json) hold the cases both
// test suites check.

/** The version of the definitions' form, written as `v`. */
export const DEFINITION_VERSION = 1;

/** How an integer column makes its values: an identity column, a serial, or none. */
export type Increment = 'identity' | 'serial' | null;

/** A referential action of a relation; null for the database's default (no action). */
export type RelationAction =
  'cascade' | 'restrict' | 'set null' | 'set default' | 'no action' | null;

/**
 * ColumnDef
 *
 * Usage:  a column of a table: its id (stable within its table, never reused, so a relation
 * keeps it through renames and moves), its name, its type as written (`varchar(80)`, `text[]`, an
 * enum's name), its modifiers, and its default, check and note (null for none).
 */
export interface ColumnDef {
  id: number;
  name: string;
  type: string;
  pk: boolean;
  notNull: boolean;
  unique: boolean;
  increment: Increment;
  default: string | null;
  check: string | null;
  note: string | null;
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22); none when left out. */
  ignore?: string[];
}

/**
 * TableDef
 *
 * Usage:  a table's definition, its brick's text: its name, its header's icon (null for the
 * table icon), its note, the next column id to give, and its columns in order. Its colour is its
 * brick's colour.
 */
export interface TableDef {
  name: string;
  icon: string | null;
  note: string | null;
  next: number;
  columns: ColumnDef[];
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22). */
  ignore?: string[];
}

/** An enum's value: its name and note (null for none). */
export interface EnumValue {
  name: string;
  note: string | null;
}

/** An enum's definition, its brick's text: its name and its values in order. */
export interface EnumDef {
  name: string;
  values: EnumValue[];
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22). */
  ignore?: string[];
}

/**
 * RelationDef
 *
 * Usage:  a relation's definition, its arrow's text: the column at its start (`from`, in the
 * start's table: the foreign key) and at its end (`to`, in the end's table), its actions and its
 * constraint's name (null: automatic). 0 for a column not chosen yet.
 */
export interface RelationDef {
  from: number;
  to: number;
  onDelete: RelationAction;
  onUpdate: RelationAction;
  name: string | null;
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22). */
  ignore?: string[];
}

const ACTIONS: readonly string[] = ['cascade', 'restrict', 'set null', 'set default', 'no action'];

function record(text: string): Record<string, unknown> | undefined {
  if (!text.startsWith('{')) {
    return undefined;
  }

  try {
    const value: unknown = JSON.parse(text);
    return typeof value === 'object' && value !== null && !Array.isArray(value)
      ? (value as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function bool(value: unknown): boolean {
  return value === true;
}

function int(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

/**
 * readIgnore
 *
 * Args:    value: a definition's `ignore`
 * Returns: the rule ids in it, sorted, each once (an unknown one kept: a later rule, or one
 *          removed); undefined for none, so a definition without it reads as before
 */
export function readIgnore(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const rules = [
    ...new Set(value.filter((rule): rule is string => typeof rule === 'string' && rule !== '')),
  ].sort();

  return rules.length > 0 ? rules : undefined;
}

// An object with its `ignore` set when it holds a rule, left out otherwise
function withIgnore<T extends object>(value: T, ignore: unknown): T {
  const rules = readIgnore(ignore);

  return rules === undefined ? value : { ...value, ignore: rules };
}

// A canonical object with its `ignore` written last, and only when it holds a rule, so every
// definition written before the design checks keeps its exact text
function ignoreLast<T extends object>(value: T, ignore: readonly string[] | undefined): T {
  return ignore === undefined || ignore.length === 0 ? value : { ...value, ignore: [...ignore] };
}

function readColumn(value: unknown): ColumnDef | undefined {
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }

  const item = value as Record<string, unknown>;
  const id = int(item['id']);

  if (id === 0) {
    return undefined;
  }

  const pk = bool(item['pk']);
  const increment = item['increment'];

  return withIgnore<ColumnDef>(
    {
      id,
      name: str(item['name']),
      type: str(item['type']),
      pk,
      // A key is never null
      notNull: pk || bool(item['notNull']),
      unique: bool(item['unique']),
      increment: increment === 'identity' || increment === 'serial' ? increment : null,
      default: strOrNull(item['default']),
      check: strOrNull(item['check']),
      note: strOrNull(item['note']),
    },
    item['ignore'],
  );
}

/**
 * readTable
 *
 * Args:    text: a table brick's text
 * Returns: its definition, or undefined when the text is not one. A column with no id, or an id
 *          seen before, is left out; `next` is kept above every id
 */
export function readTable(text: string): TableDef | undefined {
  const value = record(text);

  if (value === undefined || !Array.isArray(value['columns'])) {
    return undefined;
  }

  const seen = new Set<number>();
  const columns: ColumnDef[] = [];

  for (const item of value['columns'] as unknown[]) {
    const column = readColumn(item);

    if (column !== undefined && !seen.has(column.id)) {
      seen.add(column.id);
      columns.push(column);
    }
  }

  const highest = columns.reduce((max, column) => Math.max(max, column.id), 0);

  return withIgnore(
    {
      name: str(value['name']),
      icon: strOrNull(value['icon']),
      note: strOrNull(value['note']),
      next: Math.max(int(value['next'], 1), highest + 1),
      columns,
    },
    value['ignore'],
  );
}

/**
 * writeTable
 *
 * Args:    table: a definition
 * Returns: its canonical text: keys in a fixed order, no spaces, nulls written
 */
export function writeTable(table: TableDef): string {
  return JSON.stringify(
    ignoreLast(
      {
        v: DEFINITION_VERSION,
        name: table.name,
        icon: table.icon,
        note: table.note,
        next: table.next,
        columns: table.columns.map((column) =>
          ignoreLast(
            {
              id: column.id,
              name: column.name,
              type: column.type,
              pk: column.pk,
              notNull: column.pk || column.notNull,
              unique: column.unique,
              increment: column.increment,
              default: column.default,
              check: column.check,
              note: column.note,
            },
            column.ignore,
          ),
        ),
      },
      table.ignore,
    ),
  );
}

/**
 * readEnum
 *
 * Args:    text: an enum brick's text
 * Returns: its definition, or undefined when the text is not one
 */
export function readEnum(text: string): EnumDef | undefined {
  const value = record(text);

  if (value === undefined || !Array.isArray(value['values'])) {
    return undefined;
  }

  const values: EnumValue[] = [];

  for (const item of value['values'] as unknown[]) {
    if (typeof item === 'object' && item !== null) {
      const entry = item as Record<string, unknown>;
      values.push({ name: str(entry['name']), note: strOrNull(entry['note']) });
    }
  }

  return withIgnore({ name: str(value['name']), values }, value['ignore']);
}

/**
 * writeEnum
 *
 * Args:    enumeration: a definition
 * Returns: its canonical text
 */
export function writeEnum(enumeration: EnumDef): string {
  return JSON.stringify(
    ignoreLast(
      {
        v: DEFINITION_VERSION,
        name: enumeration.name,
        values: enumeration.values.map((value) => ({ name: value.name, note: value.note })),
      },
      enumeration.ignore,
    ),
  );
}

function action(value: unknown): RelationAction {
  return typeof value === 'string' && ACTIONS.includes(value) ? (value as RelationAction) : null;
}

/**
 * readRelation
 *
 * Args:    text: a relation arrow's text
 * Returns: its definition; an arrow whose text is not one reads as a relation with no column
 *          chosen at either end, so an old or a hand-made relation still draws
 */
export function readRelation(text: string): RelationDef {
  const value = record(text) ?? {};

  return withIgnore<RelationDef>(
    {
      from: int(value['from']),
      to: int(value['to']),
      onDelete: action(value['onDelete']),
      onUpdate: action(value['onUpdate']),
      name: strOrNull(value['name']),
    },
    value['ignore'],
  );
}

/**
 * writeRelation
 *
 * Args:    relation: a definition
 * Returns: its canonical text
 */
export function writeRelation(relation: RelationDef): string {
  return JSON.stringify(
    ignoreLast(
      {
        v: DEFINITION_VERSION,
        from: relation.from,
        to: relation.to,
        onDelete: relation.onDelete,
        onUpdate: relation.onUpdate,
        name: relation.name,
      },
      relation.ignore,
    ),
  );
}

/**
 * blankColumn
 *
 * Args:    id: its id; name: its name; type: its type ('' for none yet)
 * Returns: a column with no modifier
 */
export function blankColumn(id: number, name: string, type = ''): ColumnDef {
  return {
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
  };
}

/**
 * newTableDef
 *
 * Args:    name: the table's name
 * Returns: a table with its `id` primary key, an integer with identity (the spec's open
 *          question 2)
 */
export function newTableDef(name: string): TableDef {
  return {
    name,
    icon: null,
    note: null,
    next: 2,
    columns: [
      { ...blankColumn(1, 'id', 'integer'), pk: true, notNull: true, increment: 'identity' },
    ],
  };
}

/**
 * freeColumnName
 *
 * Args:    table: a definition; stem: the name's start
 * Returns: `<stem>_<n>`, the first n from 1 its table does not use
 */
export function freeColumnName(table: TableDef, stem = 'column'): string {
  const taken = new Set(table.columns.map((column) => column.name));

  for (let n = 1; ; n += 1) {
    if (!taken.has(`${stem}_${String(n)}`)) {
      return `${stem}_${String(n)}`;
    }
  }
}

/**
 * addColumn
 *
 * Args:    table: a definition; after: the id of the column the new one follows (undefined: at
 *          the end); name: its name (default: a free `column_<n>`); type: its type
 * Returns: the table with the column added, and the new column's id
 */
export function addColumn(
  table: TableDef,
  after?: number,
  name?: string,
  type = '',
): { table: TableDef; id: number } {
  const id = table.next;
  const column = blankColumn(id, name ?? freeColumnName(table), type);
  const at = after === undefined ? -1 : table.columns.findIndex((item) => item.id === after);
  const columns = [...table.columns];
  columns.splice(at < 0 ? columns.length : at + 1, 0, column);

  return { table: { ...table, next: id + 1, columns }, id };
}

/**
 * updateColumn
 *
 * Args:    table: a definition; id: a column's; patch: the fields changed
 * Returns: the table with the column changed; a key is made not null, and an auto-increment
 *          clears the default (it makes the value)
 */
export function updateColumn(
  table: TableDef,
  id: number,
  patch: Partial<Omit<ColumnDef, 'id'>>,
): TableDef {
  return {
    ...table,
    columns: table.columns.map((column) => {
      if (column.id !== id) {
        return column;
      }

      const next = { ...column, ...patch };

      if (next.pk) {
        next.notNull = true;
      }

      if (next.increment !== null) {
        next.default = null;
      }

      return next;
    }),
  };
}

/**
 * moveColumns
 *
 * Args:    table: a definition; ids: the columns moved; delta: -1 up, +1 down
 * Returns: the table with those columns moved one place, together; unchanged when one of them is
 *          already at the edge it moves toward
 */
export function moveColumns(table: TableDef, ids: readonly number[], delta: -1 | 1): TableDef {
  const moved = new Set(ids);
  const columns = [...table.columns];
  const indexes = columns.flatMap((column, index) => (moved.has(column.id) ? [index] : []));

  if (indexes.length === 0) {
    return table;
  }

  if ((delta < 0 && indexes[0] === 0) || (delta > 0 && indexes.at(-1) === columns.length - 1)) {
    return table;
  }

  const order = delta < 0 ? indexes : [...indexes].reverse();

  for (const index of order) {
    const other = index + delta;
    const here = columns[index];
    const there = columns[other];

    if (here !== undefined && there !== undefined) {
      columns[index] = there;
      columns[other] = here;
    }
  }

  return { ...table, columns };
}

/**
 * moveColumnTo
 *
 * Args:    table: a definition; id: the column dragged; index: its place among the columns
 *          once moved
 * Returns: the table with the column at that place
 */
export function moveColumnTo(table: TableDef, id: number, index: number): TableDef {
  const column = table.columns.find((item) => item.id === id);

  if (column === undefined) {
    return table;
  }

  const columns = table.columns.filter((item) => item.id !== id);
  columns.splice(Math.max(0, Math.min(index, columns.length)), 0, column);

  return { ...table, columns };
}

/**
 * removeColumns
 *
 * Args:    table: a definition; ids: the columns removed
 * Returns: the table without them (`next` kept, so their ids are never given again)
 */
export function removeColumns(table: TableDef, ids: readonly number[]): TableDef {
  const removed = new Set(ids);

  return { ...table, columns: table.columns.filter((column) => !removed.has(column.id)) };
}

/**
 * withRuleIgnored
 *
 * Args:    ignore: a definition's rules ignored; rule: a rule's id; ignored: whether to ignore it
 * Returns: the list with the rule added or taken out, sorted; undefined when it holds none
 *          (docs/specs/database-design-checks.md, item 22)
 */
export function withRuleIgnored(
  ignore: readonly string[] | undefined,
  rule: string,
  ignored: boolean,
): string[] | undefined {
  const rules = (ignore ?? []).filter((item) => item !== rule);

  if (ignored) {
    rules.push(rule);
  }

  return readIgnore(rules);
}

/**
 * DatabaseSelection
 *
 * Usage:  what is selected on a Database page, as the side panel, the ribbon's tab and the keys
 * read it: nothing, tables, columns of one table, an enum, a group, a relation, or several kinds.
 * Keys are the bricks' and arrows' live keys (`#id` once saved).
 */
export type DatabaseSelection =
  | { kind: 'none' }
  | { kind: 'tables'; keys: string[] }
  | { kind: 'columns'; table: string; ids: number[] }
  | { kind: 'enum'; key: string }
  | { kind: 'group'; key: string }
  | { kind: 'relation'; key: string }
  | { kind: 'mixed'; count: number };

/**
 * DatabaseEditing
 *
 * Usage:  what the engine offers the side panel and the ribbon on a Database page. Every set is
 * one change of the board (one undo step), its brick's size computed again from the definition.
 * Built by the engine (board-engine.ts); the panel only reads and calls it.
 */
export interface DatabaseEditing {
  /** What is selected now. */
  selection(): DatabaseSelection;
  /** Calls back when the selection or a selected object changes; returns the unsubscribe. */
  watch(listener: () => void): () => void;
  /** A table's, an enum's or a relation's definition, by its key. */
  table(key: string): TableDef | undefined;
  enumeration(key: string): EnumDef | undefined;
  relation(key: string): RelationDef | undefined;
  /** The brick's colour index (BRICK_COLORS), of a table, an enum or a group. */
  colorOf(key: string): number | undefined;
  /** A relation's two tables' keys and its cardinality (`1:1`, `1:N`, `N:1`, `N:N`). */
  relationEnds(key: string): { from: string; to: string; cardinality: string } | undefined;
  /** The page's tables and enums, by name, for the pickers. */
  tables(): { key: string; name: string }[];
  enums(): { key: string; name: string; values: string[] }[];
  setTable(key: string, table: TableDef): void;
  setEnum(key: string, enumeration: EnumDef): void;
  setRelation(key: string, relation: RelationDef, cardinality?: string): void;
  setColor(key: string, color: number): void;
  /** Selects columns of a table (an empty list: the table). */
  selectColumns(table: string, ids: readonly number[]): void;
  /** Deletes what is selected, as the Delete key does. */
  deleteSelection(): void;
  /**
   * The key of a saved table's or enum's brick, or of a relation's arrow (`arrow` true), by its
   * id as the page's problems name it (docs/specs/database-design-checks.md, item 25).
   */
  keyOfId?(id: number, arrow: boolean): string | undefined;
  /** Deletes one relation, one step (a quick fix's Delete the copy). */
  deleteRelation?(key: string): void;
}
