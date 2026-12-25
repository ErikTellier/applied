// A table written on the empty board (docs/specs/one-simple-app.md, item 10): its name, then a line a
// column, each with the type its name says; and the relation of a table written after another with Tab.
// Pure: it makes the definitions, and tells a draft (draft.ts) what to become.
import {
  linkingColumn,
  SQL_TYPES,
  type ColumnDef,
  type Level,
  type TableDef,
} from '@applied/contracts/database';
import type { DatabaseDraft } from './draft.js';
import { splitType } from './editing/types-offered.js';
import { sizeOf } from './model.js';
import { addColumn, changeColumn, newTable, sameName } from './table-edits.js';

// What a column's name says of its type, the first that fits
const TYPES: readonly (readonly [RegExp, string])[] = [
  [/(?:^|_)id$/iu, 'bigint'],
  [/_at$/iu, 'timestamptz'],
  [/(?:_on|(?:^|_)date|(?:^|_)day)$/iu, 'date'],
  [/^(?:is|has)_/iu, 'boolean'],
  [/(?:price|total|amount|cost|rate|weight)$/iu, 'numeric'],
  [/(?:count|quantity|number|qty)$/iu, 'integer'],
];

/**
 * writtenColumn
 *
 * Args:    line: a column as typed: its name, and its type after it when it is one of the list ("price
 *          numeric(10,2)")
 * Returns: its name and its type, guessed from the name when it is not said: a text when nothing tells
 */
export function writtenColumn(line: string): Pick<ColumnDef, 'name' | 'type' | 'size'> {
  const typed = line.trim().replace(/\s+/gu, ' ');
  const at = typed.indexOf(' ');
  const said = at < 0 ? undefined : splitType(typed.slice(at + 1));

  if (said && SQL_TYPES.includes(said.type.toLowerCase())) {
    return { name: typed.slice(0, at), ...said };
  }

  return { name: typed, type: TYPES.find(([name]) => name.test(typed))?.[1] ?? 'text', size: '' };
}

/**
 * writtenTable
 *
 * Args:    name: the table's; lines: its columns as typed; taken: the names it may not have
 * Returns: its definition: the columns written, `id` its key; the key every new table has when none is
 *          written
 */
export function writtenTable(
  name: string,
  lines: readonly string[],
  taken: Iterable<string> = [],
): TableDef {
  const made = newTable(name, taken);
  const written = lines.filter((line) => line.trim() !== '').map(writtenColumn);

  if (written.length === 0) {
    return made;
  }

  let table: TableDef = { ...made, columns: [], next: 1 };

  for (const column of written) {
    const key = sameName(column.name, 'id') && !table.columns.some((one) => one.key);
    table =
      addColumn(table, { ...column, key, increment: key && column.type === 'bigint' })?.table ??
      table;
  }

  return table;
}

/** The size a table is drawn at, for its place to be found. */
export const writtenSize = (table: TableDef, level: Level): { width: number; height: number } =>
  sizeOf(table, level);

/**
 * joinWritten
 *
 * Args:    draft: the page's, both tables in it; from: the key of the table written before; to: of the one
 *          just written after it with Tab
 * Purpose: their relation, on the columns already written for it: the one both have by the same name; the
 *          one named after the other table (`customer_id`), whichever has it; else the first table is given
 *          the column that points at the second, whose first column is its key when it has none
 */
export function joinWritten(draft: DatabaseDraft, from: string, to: string): void {
  const [before, after] = [draft.table(from), draft.table(to)];

  if (!before || !after) {
    return;
  }

  for (const column of before.columns) {
    const same = after.columns.find(
      ({ name }) => !sameName(name, 'id') && sameName(name, column.name),
    );

    if (same) {
      draft.relate({ table: from, column: column.id }, { table: to, column: same.id });
      return;
    }
  }

  const pointing = (table: TableDef, at: TableDef): ColumnDef | undefined => {
    const key = at.columns.find((column) => column.key);
    const { name } = key ? linkingColumn(at, key, []) : { name: undefined };
    return name === undefined
      ? undefined
      : table.columns.find((column) => sameName(column.name, name));
  };
  const back = pointing(after, before);

  if (back) {
    draft.relate({ table: to, column: back.id }, { table: from });
    return;
  }

  const [first] = after.columns;

  if (first && !after.columns.some(({ key }) => key)) {
    draft.setTable(to, changeColumn(after, first.id, { key: true }));
  }

  const own = pointing(before, draft.table(to) ?? after);
  draft.relate({ table: from, column: own?.id }, { table: to });
}
