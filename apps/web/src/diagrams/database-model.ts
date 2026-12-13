// A Database page's objects as data (docs/specs/database-editor.md): a table, an enum and a
// relation are each one brick or arrow whose text is its definition, a JSON object written in one
// canonical form (keys in a fixed order, no spaces), so it saves, undoes, copies and travels as any
// text. This file reads and writes those definitions and makes the pure edits on them (add, change,
// move and remove columns, an enum's values), shared by the engine, the side panel, the keys and
// the tests. The server reads the same forms (crates/applied-server/src/diagram_rules/model.rs);
// the shared fixtures (packages/contracts/fixtures/database-definitions.json) hold the cases both
// test suites check.

import {
  readChecks,
  readGenerated,
  readIndexes,
  withoutColumns,
  writeCheck,
  writeGenerated,
  writeIndex,
  type CheckDef,
  type GeneratedDef,
  type IndexDef,
} from './database-indexes.js';

import type { NamedObject, ViewDef } from './database-views.js';

import {
  prunedParts,
  readTableParts,
  writeTableParts,
  type FooterBadge,
  type RoutineDef,
  type SequenceDef,
  type TableParts,
} from './database-routines.js';

/** The version of the definitions' form, written as `v`. */
export const DEFINITION_VERSION = 1;

/** How an integer column makes its values: an identity column, a serial, or none. */
export type Increment = 'identity' | 'serial' | null;

/**
 * Detail
 *
 * Usage:  how much of a table or an enum its block shows (docs/specs/database-detail-levels.md,
 * item 1): every row (full), its keys and its relations' columns (keys), or its header alone.
 * Written in the definition only when not full.
 */
export type Detail = 'full' | 'keys' | 'header';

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
  /** Its generation (docs/specs/database-indexes.md), absent (or null) for a plain column. */
  generated?: GeneratedDef | null;
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22); none when left out. */
  ignore?: string[];
}

/**
 * TableDef
 *
 * Usage:  a table's definition, its brick's text: its name, its header's icon (null for the
 * table icon), its note, the next column id to give, and its columns in order. Its colour is its
 * brick's colour. Its triggers, partitioning, row security and policies (database-routines.ts)
 * are present only when it has them.
 */
export interface TableDef extends TableParts {
  /** Its key in its model, shared by its copies on the model's pages
   * (docs/specs/database-model-pages.md); none before it is on a model with views. */
  key?: number;
  name: string;
  /** Its schema (docs/specs/database-schemas-views.md); absent for the page's default one. */
  schema?: string;
  icon: string | null;
  note: string | null;
  next: number;
  columns: ColumnDef[];
  /** Its indexes and checks (docs/specs/database-indexes.md), absent when it has none. */
  indexes?: IndexDef[];
  checks?: CheckDef[];
  /** Its detail level; absent for full (docs/specs/database-detail-levels.md). */
  detail?: Detail;
  /** At Keys, the ids of its columns a relation of the page joins, kept by the engine with the
   * relations (followRelations), so the rows shown are read from the text alone. */
  linked?: number[];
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
  /** Its key in its model, as a table's. */
  key?: number;
  name: string;
  /** Its schema; absent for the page's default one. */
  schema?: string;
  values: EnumValue[];
  /** Header when its values are hidden; absent for full (an enum has no keys). */
  detail?: Detail;
  /** The design checks ignored on it (docs/specs/database-design-checks.md, item 22). */
  ignore?: string[];
}

/**
 * RelationDef
 *
 * Usage:  a relation's definition, its arrow's text: the column at its start (`from`, in the
 * start's table: the foreign key) and at its end (`to`, in the end's table), its actions and its
 * constraint's name (null: automatic). 0 for a column not chosen yet. A composite foreign key's
 * pairs after the first are in `more` (docs/specs/database-relations-plus.md), each a column of
 * the start's table and one of the end's, in the constraint's order; absent or empty for one pair,
 * so a one-pair relation's text is the same as before.
 */
export interface RelationDef {
  /** Its key in its model, as a table's. */
  key?: number;
  from: number;
  to: number;
  more?: [number, number][];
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

/**
 * DEFAULT_SCHEMA
 *
 * Usage:  the page's default schema, written whole in qualified names; an object in it stores no
 * schema (docs/specs/database-schemas-views.md, item 1).
 */
export const DEFAULT_SCHEMA = 'public';

/**
 * schemaOf
 *
 * Args:    value: a definition's `schema`, or a schema typed by hand
 * Returns: the schema to keep: undefined for none, an empty or non-string value, a dotted one or
 *          the default schema (one form for one meaning)
 */
export function schemaOf(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }

  const schema = value.trim();

  return schema === '' || schema.includes('.') || schema.toLowerCase() === DEFAULT_SCHEMA
    ? undefined
    : schema;
}

// The definition with its schema set, or without the key when it has none, so an object in the
// default schema reads equal to one made before schemas
function withSchema<T extends { schema?: string }>(definition: T, value: unknown): T {
  const schema = schemaOf(value);

  return schema === undefined ? definition : { ...definition, schema };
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

// A definition's key in its model, when it has one (docs/specs/database-model-pages.md)
function keyField(value: Record<string, unknown>): { key?: number } {
  const key = value['key'];
  return typeof key === 'number' && Number.isInteger(key) && key > 0 ? { key } : {};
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
  const generated = readGenerated(item['generated']);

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
      ...(generated ? { generated } : {}),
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

  const indexes = readIndexes(value['indexes'], seen);
  const checks = readChecks(value['checks'], seen);
  const read = readTableParts(value);
  // The ids of columns, indexes and checks come from one counter; the triggers' and policies'
  // from the same `next`
  const highest = [...seen].reduce((max, id) => Math.max(max, id), read.highest);
  const table = withIgnore(
    withSchema<TableDef>(
      {
        ...keyField(value),
        name: str(value['name']),
        icon: strOrNull(value['icon']),
        note: strOrNull(value['note']),
        next: Math.max(int(value['next'], 1), highest + 1),
        columns,
        ...(indexes.length > 0 ? { indexes } : {}),
        ...(checks.length > 0 ? { checks } : {}),
        ...read.parts,
      },
      value['schema'],
    ),
    value['ignore'],
  );
  const detail = readDetail(value['detail']);

  if (detail === 'header') {
    table.detail = detail;
  } else if (detail === 'keys') {
    table.detail = detail;
    const linked = Array.isArray(value['linked']) ? (value['linked'] as unknown[]) : [];
    table.linked = [...new Set(linked.map((id) => int(id)).filter((id) => id > 0))].sort(
      (a, b) => a - b,
    );
  }

  return table;
}

// A detail level as written; full for anything else
function readDetail(value: unknown): Detail {
  return value === 'keys' || value === 'header' ? value : 'full';
}

/**
 * writeTable
 *
 * Args:    table: a definition
 * Returns: its canonical text: keys in a fixed order, no spaces, nulls written; `schema` last,
 *          and only for an object outside the default schema
 */
export function writeTable(table: TableDef): string {
  const schema = schemaOf(table.schema);

  return JSON.stringify(
    ignoreLast(
      {
        v: DEFINITION_VERSION,
        ...(table.key === undefined ? {} : { key: table.key }),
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
              ...(column.generated ? { generated: writeGenerated(column.generated) } : {}),
              check: column.check,
              note: column.note,
            },
            column.ignore,
          ),
        ),
        ...(table.indexes && table.indexes.length > 0
          ? { indexes: table.indexes.map(writeIndex) }
          : {}),
        ...(table.checks && table.checks.length > 0
          ? { checks: table.checks.map(writeCheck) }
          : {}),
        ...writeTableParts(table),
        // The detail level after the parts, and only when not full, so a full table's text is as
        // before; the schema last
        ...(table.detail === 'keys'
          ? { detail: 'keys', linked: [...new Set(table.linked ?? [])].sort((a, b) => a - b) }
          : table.detail === 'header'
            ? { detail: 'header' }
            : {}),
        ...(schema === undefined ? {} : { schema }),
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

  const detail = readDetail(value['detail']);
  return withIgnore(
    withSchema<EnumDef>(
      detail === 'full'
        ? { ...keyField(value), name: str(value['name']), values }
        : { ...keyField(value), name: str(value['name']), values, detail: 'header' },
      value['schema'],
    ),
    value['ignore'],
  );
}

/**
 * writeEnum
 *
 * Args:    enumeration: a definition
 * Returns: its canonical text
 */
export function writeEnum(enumeration: EnumDef): string {
  const schema = schemaOf(enumeration.schema);

  return JSON.stringify(
    ignoreLast(
      {
        v: DEFINITION_VERSION,
        ...(enumeration.key === undefined ? {} : { key: enumeration.key }),
        name: enumeration.name,
        values: enumeration.values.map((value) => ({ name: value.name, note: value.note })),
        ...(enumeration.detail === 'keys' || enumeration.detail === 'header'
          ? { detail: 'header' }
          : {}),
        ...(schema === undefined ? {} : { schema }),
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
  const more = pairsIn(value['more']);
  const relation: RelationDef = {
    ...keyField(value),
    from: int(value['from']),
    to: int(value['to']),
    onDelete: action(value['onDelete']),
    onUpdate: action(value['onUpdate']),
    name: strOrNull(value['name']),
  };

  if (more.length > 0) {
    relation.more = more;
  }

  return withIgnore(relation, value['ignore']);
}

// A relation's further pairs: each entry two whole numbers, any other entry dropped
function pairsIn(value: unknown): [number, number][] {
  if (!Array.isArray(value)) {
    return [];
  }

  const pairs: [number, number][] = [];

  for (const item of value) {
    if (Array.isArray(item) && item.length === 2) {
      const from = int(item[0], -1);
      const to = int(item[1], -1);

      if (from >= 0 && to >= 0) {
        pairs.push([from, to]);
      }
    }
  }

  return pairs;
}

/**
 * pairsOf
 *
 * Args:    relation: a definition
 * Returns: its column pairs in order, `[from, to]` each, the first being `from` and `to`
 */
export function pairsOf(relation: Pick<RelationDef, 'from' | 'to' | 'more'>): [number, number][] {
  return [[relation.from, relation.to], ...(relation.more ?? [])];
}

/**
 * withPairs
 *
 * Args:    relation: a definition; pairs: its new column pairs, one at least
 * Returns: the definition with those pairs (`from`, `to` the first, `more` the rest)
 */
export function withPairs(relation: RelationDef, pairs: readonly [number, number][]): RelationDef {
  const [first, ...rest] = pairs;
  const next: RelationDef = { ...relation, from: first?.[0] ?? 0, to: first?.[1] ?? 0 };
  delete next.more;

  if (rest.length > 0) {
    next.more = rest.map(([from, to]) => [from, to]);
  }

  return next;
}

/**
 * endMinimum
 *
 * Args:    startTable: the foreign key's table (undefined when unknown); relation: a definition
 * Returns: the minimum at the relation's end, the referenced table (docs/specs/
 *          database-relations-plus.md, item 6): 1 when every column of the foreign key is not null
 *          or a primary key (SQL checks a composite key only when all its columns are set), else 0;
 *          0 when the table or a column is unknown
 */
export function endMinimum(
  startTable: TableDef | undefined,
  relation: Pick<RelationDef, 'from' | 'to' | 'more'>,
): 0 | 1 {
  if (!startTable) {
    return 0;
  }

  for (const [from] of pairsOf(relation)) {
    const column = startTable.columns.find((item) => item.id === from);

    if (!column || (!column.notNull && !column.pk)) {
      return 0;
    }
  }

  return 1;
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
        ...(relation.key === undefined ? {} : { key: relation.key }),
        from: relation.from,
        to: relation.to,
        ...(relation.more && relation.more.length > 0 ? { more: relation.more } : {}),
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
 * Returns: the table with the column changed; a key is made not null, an auto-increment
 *          clears the default (it makes the value), and a generation clears both (null for
 *          `generated` makes the column plain again)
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

      if (next.generated) {
        next.default = null;
        next.increment = null;
      } else if ('generated' in next) {
        delete next.generated;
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
 * Returns: the table without them (`next` kept, so their ids are never given again), taken out
 *          of its indexes too (an index left with no part goes with them)
 */
export function removeColumns(table: TableDef, ids: readonly number[]): TableDef {
  const removed = new Set(ids);

  return prunedParts(
    withoutColumns(
      { ...table, columns: table.columns.filter((column) => !removed.has(column.id)) },
      ids,
    ),
    removed,
  );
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
 * read it: nothing, tables, columns of one table or view, an index or a check of one table
 * (docs/specs/database-indexes.md), an enum, a group, a relation, a view, a view's read link, or
 * several kinds. Keys are the bricks' and arrows' live keys (`#id` once saved).
 */
export type DatabaseSelection =
  | { kind: 'none' }
  | { kind: 'tables'; keys: string[] }
  | { kind: 'columns'; table: string; ids: number[] }
  | { kind: 'index'; table: string; id: number }
  | { kind: 'check'; table: string; id: number }
  | { kind: 'enum'; key: string }
  | { kind: 'group'; key: string }
  | { kind: 'relation'; key: string }
  | { kind: 'view'; key: string }
  | { kind: 'read'; key: string }
  | { kind: 'sequence'; key: string }
  | { kind: 'routine'; key: string }
  | { kind: 'mixed'; count: number };

/** A part of a table the panel opens: its triggers, partitioning or row security, and an item's
 * id (0 for the section itself). `n` changes at every ask. */
export interface PartFocus {
  table: string;
  part: FooterBadge['kind'];
  id: number;
  n: number;
}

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
  /** A relation's two tables' keys and its cardinality (`1:1`, `1:N`, `N:1`, `N:N`); each end's
   * minimum, the start's set by hand, the end's from the foreign key's not null
   * (docs/specs/database-relations-plus.md, items 6 and 7). */
  relationEnds(
    key: string,
  ):
    | { from: string; to: string; cardinality: string; startMin?: number; endMin?: number }
    | undefined;
  /** The page's tables and enums, by name, for the pickers. */
  tables(): { key: string; name: string }[];
  enums(): { key: string; name: string; values: string[] }[];
  setTable(key: string, table: TableDef): void;
  setEnum(key: string, enumeration: EnumDef): void;
  setRelation(key: string, relation: RelationDef, cardinality?: string): void;
  /** A table's, an enum's, a group's or a relation's colour. */
  setColor(key: string, color: number): void;
  /** A relation's minimum at its foreign key's end (0 or 1), one step. */
  setStartMinimum?(key: string, min: number): void;
  /** A relation's end made mandatory or optional: Not null set or cleared on its foreign key's
   * columns (its keys stay not null), one step. */
  setEndMandatory?(key: string, mandatory: boolean): void;
  /** Selects columns of a table (an empty list: the table). */
  selectColumns(table: string, ids: readonly number[]): void;
  /** Selects an index or a check of a table (none given: the table). */
  selectPart(table: string, kind?: 'index' | 'check', id?: number): void;
  /**
   * Deletes what is selected, as the Delete key does; on a view of a model, `fromModel` deletes
   * its tables from every page (Shift+Delete, docs/specs/database-model-pages.md, item 11).
   */
  deleteSelection(fromModel?: boolean): void;
  /**
   * The key of a saved table's or enum's brick, or of a relation's arrow (`arrow` true), by its
   * id as the page's problems name it (docs/specs/database-design-checks.md, item 25).
   */
  keyOfId?(id: number, arrow: boolean): string | undefined;
  /** Deletes one relation, one step (a quick fix's Delete the copy). */
  deleteRelation?(key: string): void;
  /** A view's definition, by its key (docs/specs/database-schemas-views.md). */
  view(key: string): ViewDef | undefined;
  /** The page's views, by full name, for the pickers. */
  views(): { key: string; name: string }[];
  /** The page's tables, views and enums with their schemas, for names and the query's words. */
  objects(): NamedObject[];
  /** The schemas the page's objects use, the default one aside, sorted. */
  schemas(): string[];
  /** A read link's view and read id, and the object it reads. */
  readLink(key: string): { view: string; read: number; object: string | undefined } | undefined;
  /** The object a view's read links to, by the read's id. */
  readObject(view: string, read: number): string | undefined;
  /** Sets a view's definition; the links of its reads follow (made, removed, pointed). */
  setView(key: string, view: ViewDef, links?: ReadonlyMap<number, string>): void;
  /** Sets several objects' schema in one change (undefined: the default one). */
  setSchema(keys: readonly string[], schema: string | undefined): void;
  /** A sequence's or a routine's definition, by its key (docs/specs/database-routines.md). */
  sequence?(key: string): SequenceDef | undefined;
  routine?(key: string): RoutineDef | undefined;
  /** The page's sequences and routines, for the pickers. */
  sequences?(): { key: string; name: string }[];
  routines?(): { key: string; name: string; returns: string | null; args: number }[];
  /** Sets a sequence or a routine, its renames followed by what refers to it (one step). */
  setSequence?(key: string, sequence: SequenceDef): void;
  setRoutine?(key: string, routine: RoutineDef): void;
  /** Places a routine beside a table (a new trigger function), returning its name. */
  placeRoutine?(beside: string, routine: RoutineDef): string | undefined;
  /** Asks the panel to open a part of a table, and the part last asked. */
  openPart?(table: string, part: PartFocus['part'], id: number): void;
  partFocus?(): PartFocus | undefined;
}
