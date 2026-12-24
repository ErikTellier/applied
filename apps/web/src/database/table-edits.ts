// The edits of a table and of an enum, as functions over their definitions: each gives a new one and
// changes none (docs/specs/database-diagram.md). They know nothing of the board: what they do to the
// sizes, the relations and the other tables is a draft's (draft.ts), which takes what they give. A
// column's number is given once and never again, so what holds on to it survives every one of them.
import type {
  ColumnDef,
  EnumDef,
  EnumValueDef,
  IndexDef,
  NamedTypeDef,
  RuleDef,
  TableDef,
} from '@applied/contracts/database';
import {
  MAX_COLUMNS,
  MAX_INDEXES,
  MAX_LINE,
  MAX_RULES,
  MAX_VALUES,
} from '@applied/contracts/database';

/** A column as it is made: a name alone. */
const PLAIN_COLUMN: ColumnDef = {
  id: 0,
  name: 'column',
  type: '',
  size: '',
  key: false,
  empty: false,
  unique: false,
  increment: false,
  default: '',
  check: '',
  purpose: '',
  state: 'inPlace',
};

/** Whether two names are one: case and the spaces around aside, as the marks and the agents' tools
 * read them. */
export const sameName = (a: string, b: string): boolean =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * freeName
 *
 * Args:    name: the one wanted; taken: those there are
 * Returns: the name, or the first of `name_2`, `name_3`... that is none of them, cut to fit
 */
export function freeName(name: string, taken: Iterable<string>): string {
  const used = new Set([...taken].map((one) => one.trim().toLowerCase()));
  // "orders_2" copied is "orders_3", not "orders_2_2"
  const base = name.replace(/_\d+$/u, '');
  let free = name;

  for (let n = 2; used.has(free.trim().toLowerCase()); n += 1) {
    const end = `_${String(n)}`;
    free = `${Array.from(base)
      .slice(0, MAX_LINE - end.length)
      .join('')}${end}`;
  }

  return free;
}

/**
 * newTable, newEnum, newNamedType
 *
 * Args:    name; taken: the names a new one may not have (a draft's tableNames, typeNames)
 * Returns: a table with its primary key, `id`, as nearly every table has; an enum without values; a
 *          named type made of nothing yet; each without a schema
 */
export function newTable(name: string, taken: Iterable<string> = []): TableDef {
  return {
    kind: 'table',
    schema: '',
    name: freeName(name, taken),
    purpose: '',
    state: 'inPlace',
    level: null,
    next: 2,
    columns: [{ ...PLAIN_COLUMN, id: 1, name: 'id', type: 'bigint', key: true, increment: true }],
    indexes: [],
    rules: [],
  };
}

export function newEnum(name: string, taken: Iterable<string> = []): EnumDef {
  return {
    kind: 'enum',
    schema: '',
    name: freeName(name, taken),
    purpose: '',
    state: 'inPlace',
    values: [],
  };
}

export function newNamedType(name: string, taken: Iterable<string> = []): NamedTypeDef {
  return {
    kind: 'type',
    schema: '',
    name: freeName(name, taken),
    type: '',
    size: '',
    check: '',
    purpose: '',
    state: 'inPlace',
  };
}

/**
 * addColumn
 *
 * Args:    table; given: what of the column is known (its name made free); at: where it goes, at the
 *          end when not given
 * Returns: the table with it, and its number; undefined for a table that holds no more
 */
export function addColumn(
  table: TableDef,
  given: Partial<Omit<ColumnDef, 'id'>> = {},
  at = table.columns.length,
): { table: TableDef; column: number } | undefined {
  if (table.columns.length >= MAX_COLUMNS) {
    return undefined;
  }

  const name = freeName(
    given.name ?? PLAIN_COLUMN.name,
    table.columns.map((column) => column.name),
  );
  const columns = [...table.columns];
  columns.splice(at, 0, { ...PLAIN_COLUMN, ...given, name, id: table.next });

  return { table: { ...table, columns, next: table.next + 1 }, column: table.next };
}

/**
 * changeColumn
 *
 * Args:    table; column: its number; fields: what changes
 * Returns: the table with it changed; the same one when it has no such column. A primary key may not be
 *          empty: made one, the other is dropped
 */
export function changeColumn(
  table: TableDef,
  column: number,
  fields: Partial<Omit<ColumnDef, 'id'>>,
): TableDef {
  const exclusive =
    fields.key === true ? { empty: false } : fields.empty === true ? { key: false } : {};

  return table.columns.some(({ id }) => id === column)
    ? {
        ...table,
        columns: table.columns.map((one) =>
          one.id === column ? { ...one, ...exclusive, ...fields } : one,
        ),
      }
    : table;
}

/**
 * moveColumn
 *
 * Args:    table; column: its number; to: the place it takes among the columns, kept within them
 * Returns: the table with it there; the same one when it has no such column
 */
export function moveColumn(table: TableDef, column: number, to: number): TableDef {
  const moved = table.columns.find(({ id }) => id === column);

  if (!moved) {
    return table;
  }

  const columns = table.columns.filter((one) => one !== moved);
  columns.splice(Math.min(Math.max(to, 0), columns.length), 0, moved);

  return { ...table, columns };
}

/**
 * deleteColumn
 *
 * Args:    table; column: its number
 * Returns: the table without it, nor in its indexes, an index left with none gone too; its number is
 *          not given again. Its relations go with it in the draft
 */
export function deleteColumn(table: TableDef, column: number): TableDef {
  return {
    ...table,
    columns: table.columns.filter(({ id }) => id !== column),
    indexes: table.indexes
      .map((index) => ({
        ...index,
        columns: index.columns.filter((id) => id !== column),
        descending: index.descending.filter((id) => id !== column),
      }))
      .filter((index) => index.columns.length > 0),
  };
}

/**
 * setIndex
 *
 * Args:    table; at: the place of the index among the table's, its length for a new one; index: what
 *          it is, null to delete it
 * Returns: the table with it, its descending columns those it has, in their order; the same one for an
 *          index of no column of the table, or one too many
 */
export function setIndex(table: TableDef, at: number, index: IndexDef | null): TableDef {
  const known = new Set(table.columns.map(({ id }) => id));

  if (
    index &&
    (index.columns.length === 0 || !index.columns.every((id) => known.has(id)) || at >= MAX_INDEXES)
  ) {
    return table;
  }

  const indexes = [...table.indexes];
  indexes.splice(
    at,
    1,
    ...(index
      ? [{ ...index, descending: index.columns.filter((id) => index.descending.includes(id)) }]
      : []),
  );

  return { ...table, indexes };
}

/**
 * setRule
 *
 * Args:    table; at: the place of the rule among the table's, its length for a new one; rule: what it
 *          is, null to delete it
 * Returns: the table with it; the same one for a rule that says nothing, or one too many
 */
export function setRule(table: TableDef, at: number, rule: RuleDef | null): TableDef {
  if (rule && (rule.check.trim() === '' || at >= MAX_RULES)) {
    return table;
  }

  const rules = [...table.rules];
  rules.splice(at, 1, ...(rule ? [rule] : []));

  return { ...table, rules };
}

/**
 * setValues
 *
 * Args:    list: an enum; names: its values in their order, one that was there keeping what it means
 * Returns: the enum with them, the empty ones and those said twice left out
 */
export function setValues(list: EnumDef, names: readonly string[]): EnumDef {
  const kept = [...new Set(names.map((name) => name.trim()).filter((name) => name !== ''))];

  return {
    ...list,
    values: kept
      .slice(0, MAX_VALUES)
      .map((name) => list.values.find((value) => value.name === name) ?? { name, purpose: '' }),
  };
}

/**
 * changeValue
 *
 * Args:    list: an enum; at: the place of a value, their count for a new one; fields: what changes, null
 *          to delete it
 * Returns: the enum with it; the same one for a value without a name, or of a name it has already
 */
export function changeValue(
  list: EnumDef,
  at: number,
  fields: Partial<EnumValueDef> | null,
): EnumDef {
  const values = [...list.values];

  if (fields === null) {
    values.splice(at, 1);
    return { ...list, values };
  }

  const value = { name: '', purpose: '', ...values[at], ...fields };
  const name = value.name.trim();

  if (
    name === '' ||
    at >= MAX_VALUES ||
    values.some((one, place) => place !== at && one.name === name)
  ) {
    return list;
  }

  values.splice(at, 1, { ...value, name });

  return { ...list, values };
}

/** A value of an enum moved to another place among them, kept within them. */
export function moveValue(list: EnumDef, at: number, to: number): EnumDef {
  const values = [...list.values];
  values.splice(Math.min(Math.max(to, 0), values.length), 0, ...values.splice(at, 1));

  return { ...list, values };
}
