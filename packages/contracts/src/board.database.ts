// The definitions of a database page (docs/specs/database-diagram.md): a table with its columns and
// its indexes, an enum, a group, and a relation between the columns of two tables. A table, an enum and a group hold
// theirs beside their brick's other fields, a relation beside its arrow's, as a short JSON.
//
// There is one way to write each definition (its keys in a fixed order, what has its usual value left
// out), so two sides that hold the same thing hold the same text; the server accepts a text only when
// it reads back to itself. Written once here and once in Rust
// (crates/applied-contracts/src/database.rs), over the same fixtures (fixtures/database.json).
//
// A column is named by a number that is its table's own and never given twice (`next` is the one to
// come), so a relation, an index and an undo hold on to it through a rename or a move.
//
// Loaded with a database page alone: the first script checks a definition by its kind only
// (definitionKind, board.brick.ts).
import { MAX_DEFINITION_LENGTH } from './board.brick.js';

/** The longest name, type and length of a type, on one line; the longest default and check; the
 * longest sentence that says what something is for. */
export const MAX_LINE = 200;
export const MAX_EXPRESSION = 1_000;
export const MAX_PURPOSE = 5_000;

/** The most columns of a table, indexes of one, and values of an enum. */
export const MAX_COLUMNS = 1_000;
export const MAX_INDEXES = 100;
export const MAX_VALUES = 1_000;

/** The most pairs of columns a relation joins: as many as PostgreSQL takes. */
export const MAX_PAIRS = 32;

/** Where a table, a column, an enum, a group or a relation stands beside the real database: in place,
 * to come, or to go. */
export type State = 'inPlace' | 'planned' | 'remove';

/** How much of its table a block shows: everything, its keys and the columns that are linked, or its
 * name alone; the page's, unless a table has one of its own. */
export type Level = 'all' | 'keys' | 'names';

/** A table's column: its number, its name, its type and the type's length or precision ("80",
 * "12,2"), whether it is of the primary key, may be empty, is unique, counts by itself, its default
 * and its check as written, and what it is for. */
export interface ColumnDef {
  id: number;
  name: string;
  type: string;
  size: string;
  key: boolean;
  empty: boolean;
  unique: boolean;
  increment: boolean;
  default: string;
  check: string;
  purpose: string;
  state: State;
}

/** An index of a table: its columns by their numbers, in its order. */
export interface IndexDef {
  name: string;
  unique: boolean;
  columns: number[];
}

/** A table: `next` is the number its next column takes; `level` its own level of detail, null for its
 * page's. */
export interface TableDef {
  kind: 'table';
  name: string;
  purpose: string;
  state: State;
  level: Level | null;
  next: number;
  columns: ColumnDef[];
  indexes: IndexDef[];
}

/** An enum's value, with what it means. */
export interface EnumValueDef {
  name: string;
  purpose: string;
}

/** An enum: a column typed with its name takes one of its values. */
export interface EnumDef {
  kind: 'enum';
  name: string;
  purpose: string;
  state: State;
  values: EnumValueDef[];
}

/** A group of tables, a frame's definition: its name is the frame's title, what it holds are the
 * frame's children. */
export interface GroupDef {
  kind: 'group';
  purpose: string;
  state: State;
}

/** How many rows may stand at an end of a relation. */
export type EndCount = 'one' | 'many';

/** The actions a deletion of the row pointed at may have, '' for none said. */
export const ON_DELETE = ['', 'restrict', 'cascade', 'setNull', 'setDefault'] as const;
export type OnDelete = (typeof ON_DELETE)[number];

/** Two columns a relation joins: the number of the one that points, then of the one pointed at. */
export type ColumnPair = readonly [from: number, to: number];

/** An arrow's definition: the columns it joins, one pair or more, from the table its start is on (the
 * one that points) to the one its end is on, no column twice on a side; how many rows may stand at each
 * end, and what a deletion of the row pointed at does. */
export interface RelationDef {
  kind: 'relation';
  pairs: readonly ColumnPair[];
  fromEnd: EndCount;
  toEnd: EndCount;
  onDelete: OnDelete;
  purpose: string;
  state: State;
}

export type Definition = TableDef | EnumDef | GroupDef | RelationDef;

// A record as received, whose fields are anything
interface Received {
  [name: string]: unknown;
  kind?: unknown;
  id?: unknown;
  next?: unknown;
  fromEnd?: unknown;
  toEnd?: unknown;
  state?: unknown;
  level?: unknown;
}

// Thrown by the readers below, told by readDefinition as null
class NotADefinition extends Error {}

/**
 * readDefinition
 *
 * Args:    text: a definition
 * Returns: what it says; null when it is not one (a name missing, a column's number given twice or not
 *          under `next`, an index of a column that is not there...)
 */
export function readDefinition(text: string): Definition | null {
  if (text === '' || Array.from(text).length > MAX_DEFINITION_LENGTH) {
    return null;
  }

  try {
    return definitionOf(recordOf(JSON.parse(text)));
  } catch (error) {
    if (error instanceof NotADefinition || error instanceof SyntaxError) {
      return null;
    }

    throw error;
  }
}

function definitionOf(value: Received): Definition {
  const state = stateOf(value);

  switch (value.kind) {
    case 'table':
      return tableOf(value, state);
    case 'enum':
      return {
        kind: 'enum',
        name: nameOf(value),
        purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
        state,
        values: listOf(value, 'values', MAX_VALUES).map((one) => {
          const record = recordOf(one);

          return { name: nameOf(record), purpose: textOf(record, 'purpose', MAX_PURPOSE, true) };
        }),
      };
    case 'group':
      return { kind: 'group', purpose: textOf(value, 'purpose', MAX_PURPOSE, true), state };
    case 'relation': {
      const said = textOf(value, 'onDelete', MAX_LINE, false);
      const onDelete = ON_DELETE.find((action) => action === said);

      return onDelete === undefined
        ? refuse()
        : {
            kind: 'relation',
            pairs: pairsOf(value),
            fromEnd: endOf(value.fromEnd),
            toEnd: endOf(value.toEnd),
            onDelete,
            purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
            state,
          };
    }
    default:
      return refuse();
  }
}

function tableOf(value: Received, state: State): TableDef {
  const next = numberOf(value.next);
  const seen = new Set<number>();
  const columns = listOf(value, 'columns', MAX_COLUMNS).map((one) => {
    const column = recordOf(one);
    const id = numberOf(column.id);

    if (id >= next || seen.has(id)) {
      return refuse();
    }

    seen.add(id);

    return {
      id,
      name: nameOf(column),
      type: textOf(column, 'type', MAX_LINE, false),
      size: textOf(column, 'size', MAX_LINE, false),
      key: flagOf(column, 'key'),
      empty: flagOf(column, 'empty'),
      unique: flagOf(column, 'unique'),
      increment: flagOf(column, 'increment'),
      default: textOf(column, 'default', MAX_EXPRESSION, true),
      check: textOf(column, 'check', MAX_EXPRESSION, true),
      purpose: textOf(column, 'purpose', MAX_PURPOSE, true),
      state: stateOf(column),
    };
  });
  const indexes = listOf(value, 'indexes', MAX_INDEXES).map((one) => {
    const index = recordOf(one);
    const held = listOf(index, 'columns', MAX_COLUMNS).map(numberOf);

    return held.length === 0 || held.some((id) => !seen.has(id))
      ? refuse()
      : {
          name: textOf(index, 'name', MAX_LINE, false),
          unique: flagOf(index, 'unique'),
          columns: held,
        };
  });
  const { level = null } = value;

  if (level !== null && level !== 'all' && level !== 'keys' && level !== 'names') {
    return refuse();
  }

  return {
    kind: 'table',
    name: nameOf(value),
    purpose: textOf(value, 'purpose', MAX_PURPOSE, true),
    state,
    level,
    next,
    columns,
    indexes,
  };
}

function refuse(): never {
  throw new NotADefinition();
}

function recordOf(value: unknown): Received {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Received)
    : refuse();
}

// A text of a record, '' when it is left out: `longest` characters at most, on one line unless `lines`
function textOf(value: Received, name: string, longest: number, lines: boolean): string {
  const text = value[name] === undefined ? '' : value[name];

  return typeof text === 'string' &&
    Array.from(text).length <= longest &&
    (lines || !text.includes('\n'))
    ? text
    : refuse();
}

function nameOf(value: Received): string {
  const name = textOf(value, 'name', MAX_LINE, false);

  return name === '' ? refuse() : name;
}

function flagOf(value: Received, name: string): boolean {
  const flag = value[name] === undefined ? false : value[name];

  return typeof flag === 'boolean' ? flag : refuse();
}

function endOf(value: unknown): EndCount {
  return value === 'one' || value === 'many' ? value : refuse();
}

function numberOf(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 0xffff_ffff
    ? value
    : refuse();
}

// A relation's pairs, one at least, no column twice on a side
function pairsOf(value: Received): ColumnPair[] {
  const pairs = listOf(value, 'pairs', MAX_PAIRS).map((one): ColumnPair => {
    const sides: unknown[] = Array.isArray(one) ? one : refuse();

    return sides.length === 2 ? [numberOf(sides[0]), numberOf(sides[1])] : refuse();
  });

  return pairs.length > 0 &&
    [0, 1].every((side) => new Set(pairs.map((pair) => pair[side])).size === pairs.length)
    ? pairs
    : refuse();
}

function stateOf({ state = 'inPlace' }: Received): State {
  return state === 'inPlace' || state === 'planned' || state === 'remove' ? state : refuse();
}

function listOf(value: Received, name: string, most: number): unknown[] {
  const list = value[name] === undefined ? [] : value[name];

  return Array.isArray(list) && list.length <= most ? list : refuse();
}

/**
 * writeDefinition
 *
 * Args:    definition: a table, an enum, a group or a relation
 * Returns: its text, the one way to write it
 */
export function writeDefinition(definition: Definition): string {
  const { kind, state } = definition;
  const purpose = told(definition.purpose);
  const standing = state === 'inPlace' ? undefined : state;

  switch (definition.kind) {
    case 'table':
      return JSON.stringify({
        kind,
        name: definition.name,
        purpose,
        state: standing,
        level: definition.level ?? undefined,
        next: definition.next,
        columns: definition.columns.map((column) => ({
          id: column.id,
          name: column.name,
          type: told(column.type),
          size: told(column.size),
          key: flag(column.key),
          empty: flag(column.empty),
          unique: flag(column.unique),
          increment: flag(column.increment),
          default: told(column.default),
          check: told(column.check),
          purpose: told(column.purpose),
          state: column.state === 'inPlace' ? undefined : column.state,
        })),
        indexes:
          definition.indexes.length === 0
            ? undefined
            : definition.indexes.map((index) => ({
                name: told(index.name),
                unique: flag(index.unique),
                columns: index.columns,
              })),
      });
    case 'enum':
      return JSON.stringify({
        kind,
        name: definition.name,
        purpose,
        state: standing,
        values: definition.values.map((value) => ({
          name: value.name,
          purpose: told(value.purpose),
        })),
      });
    case 'group':
      return JSON.stringify({ kind, purpose, state: standing });
    case 'relation':
      return JSON.stringify({
        kind,
        pairs: definition.pairs,
        fromEnd: definition.fromEnd,
        toEnd: definition.toEnd,
        onDelete: told(definition.onDelete),
        purpose,
        state: standing,
      });
  }
}

// What has its usual value is left out: JSON.stringify writes no undefined
function told(text: string): string | undefined {
  return text === '' ? undefined : text;
}

function flag(value: boolean): true | undefined {
  return value ? true : undefined;
}

/** The types offered (docs/specs/database-diagram.md, item 6): one list for every database, the most
 * used first; another word is accepted. */
export const SQL_TYPES: readonly string[] = [
  'bigint',
  'integer',
  'text',
  'varchar',
  'boolean',
  'timestamptz',
  'timestamp',
  'date',
  'numeric',
  'uuid',
  'jsonb',
  'smallint',
  'char',
  'double precision',
  'real',
  'decimal',
  'float',
  'money',
  'datetime',
  'time',
  'timetz',
  'interval',
  'json',
  'xml',
  'bytea',
  'blob',
  'binary',
  'varbinary',
  'bit',
  'inet',
  'tinyint',
  'nvarchar',
];

// The types' synonyms, each under the one name they are compared by
const SYNONYMS: Readonly<Record<string, string>> = {
  int: 'integer',
  int4: 'integer',
  serial: 'integer',
  int8: 'bigint',
  bigserial: 'bigint',
  int2: 'smallint',
  smallserial: 'smallint',
  bool: 'boolean',
  decimal: 'numeric',
  'character varying': 'varchar',
  'timestamp with time zone': 'timestamptz',
};

const plainType = (type: string): string => {
  const plain = type.trim().toLowerCase();
  return Object.hasOwn(SYNONYMS, plain) ? (SYNONYMS[plain] ?? plain) : plain;
};

/**
 * sameType
 *
 * Args:    a, b: two columns' types as written
 * Returns: whether a relation may join them: the same name, case and spaces around aside, a few
 *          synonyms taken as one (int and integer, bool and boolean, decimal and numeric...)
 */
export function sameType(a: string, b: string): boolean {
  return plainType(a) === plainType(b);
}

/**
 * drawnPair
 *
 * Args:    def: a relation
 * Returns: the pair whose rows its one line ends on: the last. Where a key is of several columns, the
 *          first ones are most often those every relation of the table shares (a tenant), the last its own
 */
export function drawnPair({ pairs }: Pick<RelationDef, 'pairs'>): ColumnPair {
  return pairs.at(-1) ?? [0, 0];
}

/**
 * holdsOnce
 *
 * Args:    table; columns: some of its columns, by their numbers
 * Returns: whether no two of its rows may hold the same values there: one of them is unique, or they
 *          have among them the whole primary key or all the columns of a unique index. A relation that
 *          leaves them comes from one row at most
 */
export function holdsOnce(
  table: Pick<TableDef, 'columns' | 'indexes'>,
  columns: readonly number[],
): boolean {
  const within = (ids: number[]): boolean =>
    ids.length > 0 && ids.every((id) => columns.includes(id));

  return (
    within(table.columns.filter(({ key }) => key).map(({ id }) => id)) ||
    table.columns.some(({ id, unique }) => unique && columns.includes(id)) ||
    table.indexes.some((index) => index.unique && within(index.columns))
  );
}

/**
 * linkingColumn
 *
 * Args:    to: the table a relation goes to; key: its column there; taken: the names the table it
 *          leaves has already
 * Returns: the column that points at it, its number still to give (0): named after one row of the
 *          table ("customers" gives "customer_id"), of the key's type, that of a counter being the
 *          number it counts
 */
export function linkingColumn(
  to: Pick<TableDef, 'name'>,
  key: Pick<ColumnDef, 'type' | 'size'>,
  taken: readonly string[],
): ColumnDef {
  const base = `${oneOf(to.name)}_id`;
  const used = new Set(taken.map((name) => name.toLowerCase()));
  let name = base;

  for (let n = 2; used.has(name.toLowerCase()); n++) {
    name = `${base}_${String(n)}`;
  }

  return {
    id: 0,
    name,
    type: /^\s*(big|small)?serial\s*$/i.test(key.type) ? plainType(key.type) : key.type,
    size: key.size,
    key: false,
    empty: false,
    unique: false,
    increment: false,
    default: '',
    check: '',
    purpose: '',
    state: 'inPlace',
  };
}

// One row of a table named in the plural, by the usual English endings; a name that has none of them
// is kept. Cut so that "_id" and a number still fit on a name's line
function oneOf(table: string): string {
  const letters = Array.from(table).slice(0, MAX_LINE - 10);
  const name = letters.join('');
  const cut = (count: number, instead = ''): string => letters.slice(0, -count).join('') + instead;

  if (/(movies|cookies)$/i.test(name)) {
    return cut(1);
  }

  if (/(ss|us|is|series|news)$/i.test(name)) {
    return name;
  }

  if (letters.length > 4 && /ies$/i.test(name)) {
    return cut(3, 'y');
  }

  if (/(sses|shes|ches|xes|tuses)$/i.test(name)) {
    return cut(2);
  }

  return letters.length > 1 && /s$/i.test(name) ? cut(1) : name;
}
