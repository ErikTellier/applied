// A table's indexes, checks and generated columns (docs/specs/database-indexes.md): parts of the
// table's definition (database-model.ts), written in its text only when set, so a table without
// them keeps its text. This file reads and writes those parts, makes the pure edits on them (add,
// change, remove; a column renamed or deleted followed), gives the automatic names, the index that
// serves a lookup (`coveringIndex`, which the design checks rely on), and the one small tokenizer
// that finds the names an SQL expression uses. The server reads the same forms
// (crates/applied-server/src/diagram_rules/indexes.rs); the shared fixtures
// (packages/contracts/fixtures/database-definitions.json and database-expressions.json) hold the
// cases both test suites check.
import type { ColumnDef, TableDef } from './database-model.js';

/** The methods an index may name; none means the database's default (btree). */
export const INDEX_METHODS = [
  'btree',
  'hash',
  'gin',
  'gist',
  'brin',
  'spgist',
  'fulltext',
  'spatial',
] as const;

/** An index's method. */
export type IndexMethod = (typeof INDEX_METHODS)[number];

/**
 * IndexPart
 *
 * Usage:  one part of an index, in its order: a column of the table (its id) or an expression as
 * written (exactly one of the two is set), and its direction.
 */
export interface IndexPart {
  column: number | null;
  expr: string | null;
  desc: boolean;
}

/**
 * IndexDef
 *
 * Usage:  an index of a table: its id (from the table's counter, shared with the columns and the
 * checks), its name (null: automatic), whether it is unique, its method (null: the default), its
 * parts in order, its condition (null: not partial) and its note.
 */
export interface IndexDef {
  id: number;
  name: string | null;
  unique: boolean;
  method: IndexMethod | null;
  parts: IndexPart[];
  where: string | null;
  note: string | null;
}

/**
 * CheckDef
 *
 * Usage:  a check constraint of a table: its id, its name (null: automatic), its expression ('' for
 * none yet, a problem) and its note.
 */
export interface CheckDef {
  id: number;
  name: string | null;
  expr: string;
  note: string | null;
}

/** A generated column's expression ('' for none yet) and whether it is stored or virtual. */
export interface GeneratedDef {
  expr: string;
  stored: boolean;
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function id(value: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
}

function entries(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value)
    ? value.filter(
        (item): item is Record<string, unknown> => typeof item === 'object' && item !== null,
      )
    : [];
}

function readPart(item: Record<string, unknown>): IndexPart | undefined {
  const column = id(item['column']);
  const expr = item['expr'];

  if (column > 0) {
    return { column, expr: null, desc: item['desc'] === true };
  }

  return typeof expr === 'string' ? { column: null, expr, desc: item['desc'] === true } : undefined;
}

/**
 * readIndexes
 *
 * Args:    value: a definition's `indexes`; seen: the ids the table gave already (its columns'),
 *          added to as indexes are read
 * Returns: the indexes, an index with no id or an id seen before left out, a part with neither a
 *          column nor an expression left out, an unknown method read as none
 */
export function readIndexes(value: unknown, seen: Set<number>): IndexDef[] {
  const indexes: IndexDef[] = [];

  for (const item of entries(value)) {
    const index = id(item['id']);

    if (index === 0 || seen.has(index)) {
      continue;
    }

    seen.add(index);
    const method = item['method'];
    indexes.push({
      id: index,
      name: strOrNull(item['name']),
      unique: item['unique'] === true,
      method: (INDEX_METHODS as readonly unknown[]).includes(method)
        ? (method as IndexMethod)
        : null,
      parts: entries(item['parts']).flatMap((part) => readPart(part) ?? []),
      where: strOrNull(item['where']),
      note: strOrNull(item['note']),
    });
  }

  return indexes;
}

/**
 * readChecks
 *
 * Args:    value: a definition's `checks`; seen: the ids the table gave already, added to
 * Returns: the checks, one with no id or an id seen before left out
 */
export function readChecks(value: unknown, seen: Set<number>): CheckDef[] {
  const checks: CheckDef[] = [];

  for (const item of entries(value)) {
    const check = id(item['id']);

    if (check === 0 || seen.has(check)) {
      continue;
    }

    seen.add(check);
    const expr = item['expr'];
    checks.push({
      id: check,
      name: strOrNull(item['name']),
      expr: typeof expr === 'string' ? expr : '',
      note: strOrNull(item['note']),
    });
  }

  return checks;
}

/**
 * readGenerated
 *
 * Args:    value: a column's `generated`
 * Returns: its generation, or undefined for a plain column (null, missing, or not an object)
 */
export function readGenerated(value: unknown): GeneratedDef | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined;
  }

  const item = value as Record<string, unknown>;
  const expr = item['expr'];

  return { expr: typeof expr === 'string' ? expr : '', stored: item['stored'] !== false };
}

/**
 * writeIndex, writeCheck, writeGenerated
 *
 * Args:    a part of a table
 * Returns: its canonical object: keys in a fixed order, nulls written
 */
export function writeIndex(index: IndexDef): Record<string, unknown> {
  return {
    id: index.id,
    name: index.name,
    unique: index.unique,
    method: index.method,
    parts: index.parts.map((part) => ({
      column: part.column,
      expr: part.column === null ? (part.expr ?? '') : null,
      desc: part.desc,
    })),
    where: index.where,
    note: index.note,
  };
}

export function writeCheck(check: CheckDef): Record<string, unknown> {
  return { id: check.id, name: check.name, expr: check.expr, note: check.note };
}

export function writeGenerated(generated: GeneratedDef): Record<string, unknown> {
  return { expr: generated.expr, stored: generated.stored };
}

/**
 * indexesOf, checksOf
 *
 * Args:    table: a definition
 * Returns: its indexes, its checks (none when the definition has none)
 */
export function indexesOf(table: TableDef): readonly IndexDef[] {
  return table.indexes ?? [];
}

export function checksOf(table: TableDef): readonly CheckDef[] {
  return table.checks ?? [];
}

/**
 * withParts
 *
 * Args:    table: a definition; indexes, checks: its new lists
 * Returns: the table holding them, a list left empty taken off (so a table without them keeps its
 *          text)
 */
export function withParts(
  table: TableDef,
  indexes: readonly IndexDef[],
  checks: readonly CheckDef[],
): TableDef {
  const rest: TableDef = { ...table };
  delete rest.indexes;
  delete rest.checks;
  return {
    ...rest,
    ...(indexes.length > 0 ? { indexes: [...indexes] } : {}),
    ...(checks.length > 0 ? { checks: [...checks] } : {}),
  };
}

// --- Names -------------------------------------------------------------------------------------

/**
 * autoIndexName
 *
 * Args:    table: a definition; index: one of its indexes
 * Returns: the name PostgreSQL would give it: the table's, its parts' columns (`expr` for an
 *          expression) joined by `_`, then `_key` for a unique index or `_idx`
 */
export function autoIndexName(table: TableDef, index: IndexDef): string {
  const parts = index.parts.map((part) =>
    part.column === null
      ? 'expr'
      : (table.columns.find((column) => column.id === part.column)?.name ?? 'column'),
  );

  return [table.name, ...parts, index.unique ? 'key' : 'idx'].join('_');
}

/**
 * autoCheckName
 *
 * Args:    table: a definition; check: one of its checks
 * Returns: `<table>_check` for the first, then `<table>_check1`, `_check2`… by its place, as
 *          PostgreSQL names them
 */
export function autoCheckName(table: TableDef, check: CheckDef): string {
  const place = checksOf(table).findIndex((item) => item.id === check.id);
  return `${table.name}_check${place > 0 ? String(place) : ''}`;
}

/** An index's or a check's name: its own, else its automatic one. */
export function indexName(table: TableDef, index: IndexDef): string {
  return index.name ?? autoIndexName(table, index);
}

export function checkName(table: TableDef, check: CheckDef): string {
  return check.name ?? autoCheckName(table, check);
}

/**
 * indexParts
 *
 * Args:    table: a definition; index: one of its indexes
 * Returns: its parts as the footer writes them, `(customer_id, created_at DESC)`, with its
 *          condition after them: `WHERE revoked_at IS NULL`
 */
export function indexParts(table: TableDef, index: IndexDef): string {
  const parts = index.parts.map((part) => {
    const name =
      part.column === null
        ? (part.expr ?? '')
        : (table.columns.find((column) => column.id === part.column)?.name ?? '?');
    return part.desc ? `${name} DESC` : name;
  });
  const where = index.where === null ? '' : ` WHERE ${index.where}`;

  return `(${parts.join(', ')})${where}`;
}

/**
 * footerSummary
 *
 * Args:    table: a definition
 * Returns: its folded footer's line, `3 indexes · 1 check`, or '' when it has neither (no footer)
 */
export function footerSummary(table: TableDef): string {
  const count = (n: number, one: string, many: string): string =>
    `${String(n)} ${n === 1 ? one : many}`;
  const indexes = indexesOf(table).length;
  const checks = checksOf(table).length;

  return [
    ...(indexes > 0 ? [count(indexes, 'index', 'indexes')] : []),
    ...(checks > 0 ? [count(checks, 'check', 'checks')] : []),
  ].join(' · ');
}

/**
 * isIndexed
 *
 * Args:    table: a definition; column: one of its columns' id
 * Returns: whether the column is a part of one of its indexes (as a column, not inside an
 *          expression): its row shows `IX`
 */
export function isIndexed(table: TableDef, column: number): boolean {
  return indexesOf(table).some((index) => index.parts.some((part) => part.column === column));
}

// --- The index other specs rely on ---------------------------------------------------------------

/** What serves a lookup on some columns: an index, the primary key, or a unique column. */
export type Covering =
  { kind: 'index'; id: number } | { kind: 'primary' } | { kind: 'unique'; column: number };

/**
 * coveringIndex
 *
 * Args:    table: a definition; columns: the ids of the columns looked up (a foreign key's)
 * Returns: the first thing that serves a lookup on them, or undefined: an index whose leading
 *          parts are exactly those columns, in any order, as columns, with no condition; the
 *          primary key whose leading columns (in the table's order) are those; a column marked
 *          Unique when it is the one looked up. The design checks ("a foreign key without an
 *          index") rely on this alone.
 */
export function coveringIndex(table: TableDef, columns: readonly number[]): Covering | undefined {
  const wanted = new Set(columns);

  if (wanted.size === 0) {
    return undefined;
  }

  const leads = (ids: readonly (number | null)[]): boolean =>
    ids.length >= wanted.size &&
    ids.slice(0, wanted.size).every((item) => item !== null && wanted.has(item));

  for (const index of indexesOf(table)) {
    if (index.where === null && leads(index.parts.map((part) => part.column))) {
      return { kind: 'index', id: index.id };
    }
  }

  const keys = table.columns.filter((column) => column.pk).map((column) => column.id);

  if (keys.length > 0 && leads(keys)) {
    return { kind: 'primary' };
  }

  const [only] = wanted;
  const unique = table.columns.find((column) => column.unique && column.id === only);

  return wanted.size === 1 && unique ? { kind: 'unique', column: unique.id } : undefined;
}

// --- Expressions -------------------------------------------------------------------------------

/** The words an expression may use that are not names: SQL's keywords and literals. */
export const SQL_WORDS: ReadonlySet<string> = new Set([
  'all',
  'and',
  'any',
  'array',
  'as',
  'asc',
  'at',
  'between',
  'both',
  'case',
  'cast',
  'collate',
  'current_date',
  'current_time',
  'current_timestamp',
  'current_user',
  'day',
  'default',
  'desc',
  'distinct',
  'else',
  'end',
  'escape',
  'exists',
  'false',
  'first',
  'from',
  'hour',
  'ilike',
  'in',
  'interval',
  'is',
  'isnull',
  'last',
  'leading',
  'like',
  'localtime',
  'localtimestamp',
  'minute',
  'month',
  'not',
  'notnull',
  'null',
  'nulls',
  'or',
  'second',
  'session_user',
  'similar',
  'some',
  'then',
  'time',
  'trailing',
  'true',
  'unknown',
  'user',
  'when',
  'with',
  'without',
  'year',
  'zone',
]);

/**
 * ExpressionName
 *
 * Usage:  a name an expression uses: as written (a quoted one without its quotes), whether it was
 * quoted (then compared exactly, else case aside), and where it lies in the text (its quotes
 * included).
 */
export interface ExpressionName {
  name: string;
  quoted: boolean;
  start: number;
  end: number;
}

const WORD_START = /[A-Za-z_À-￿]/;
const WORD = /[A-Za-z0-9_$À-￿]/;

/**
 * expressionTokens
 *
 * Args:    expr: an SQL expression as written
 * Returns: the names it uses, in order: words that are not SQL's keywords or literals, not a
 *          function called (a word followed by `(`), not a type (the words after `::`), not a
 *          qualifier (a word followed by `.`: `o.total` names `total`); string literals, numbers
 *          and operators skipped
 */
export function expressionTokens(expr: string): ExpressionName[] {
  const names: ExpressionName[] = [];
  let at = 0;
  let afterCast = false;

  const nextChar = (from: number): string => {
    let k = from;

    while (k < expr.length && /\s/.test(expr[k] ?? '')) {
      k += 1;
    }

    return expr[k] ?? '';
  };

  while (at < expr.length) {
    const char = expr[at] ?? '';

    if (char === "'") {
      // A string literal, '' inside it a quote
      at += 1;

      while (at < expr.length) {
        if (expr[at] === "'" && expr[at + 1] === "'") {
          at += 2;
        } else if (expr[at] === "'") {
          at += 1;
          break;
        } else {
          at += 1;
        }
      }

      afterCast = false;
      continue;
    }

    if (char === '"') {
      const start = at;
      let name = '';
      at += 1;

      while (at < expr.length) {
        if (expr[at] === '"' && expr[at + 1] === '"') {
          name += '"';
          at += 2;
        } else if (expr[at] === '"') {
          at += 1;
          break;
        } else {
          name += expr[at] ?? '';
          at += 1;
        }
      }

      const follows = nextChar(at);

      if (!afterCast && follows !== '(' && follows !== '.' && name !== '') {
        names.push({ name, quoted: true, start, end: at });
      }

      afterCast = false;
      continue;
    }

    if (/[0-9]/.test(char)) {
      while (at < expr.length && /[0-9.eE]/.test(expr[at] ?? '')) {
        at += 1;
      }

      continue;
    }

    if (WORD_START.test(char)) {
      const start = at;

      while (at < expr.length && WORD.test(expr[at] ?? '')) {
        at += 1;
      }

      const name = expr.slice(start, at);
      const follows = nextChar(at);

      if (!afterCast && follows !== '(' && follows !== '.' && !SQL_WORDS.has(name.toLowerCase())) {
        names.push({ name, quoted: false, start, end: at });
      }

      // A type's words after `::` (`character varying`) are all the type's
      continue;
    }

    if (char === ':' && expr[at + 1] === ':') {
      afterCast = true;
      at += 2;
      continue;
    }

    if (!/\s/.test(char)) {
      afterCast = false;
    }

    at += 1;
  }

  return names;
}

/**
 * expressionNames
 *
 * Args:    expr: an SQL expression
 * Returns: the names it uses (expressionTokens), each once, in order
 */
export function expressionNames(expr: string): string[] {
  return [...new Set(expressionTokens(expr).map((token) => token.name))];
}

// Whether a name written in an expression is a column's name
function sameName(token: ExpressionName, name: string): boolean {
  return token.quoted ? token.name === name : token.name.toLowerCase() === name.toLowerCase();
}

/**
 * renameInExpression
 *
 * Args:    expr: an SQL expression; from: a column's old name; to: its new one
 * Returns: the expression with every use of the name replaced (whole names only, outside string
 *          literals; a quoted one stays quoted)
 */
export function renameInExpression(expr: string, from: string, to: string): string {
  let out = '';
  let at = 0;

  for (const token of expressionTokens(expr)) {
    if (sameName(token, from)) {
      out += expr.slice(at, token.start);
      out += token.quoted ? `"${to.replaceAll('"', '""')}"` : to;
      at = token.end;
    }
  }

  return out + expr.slice(at);
}

/**
 * namesColumn
 *
 * Args:    expr: an SQL expression; name: a column's name
 * Returns: whether the expression uses the column
 */
export function namesColumn(expr: string, name: string): boolean {
  return expressionTokens(expr).some((token) => sameName(token, name));
}

// --- Edits -------------------------------------------------------------------------------------

/**
 * addIndex
 *
 * Args:    table: a definition; columns: the ids of its parts' columns, in order; unique
 * Returns: the table with the index added at the end (its id the table's next), and its id
 */
export function addIndex(
  table: TableDef,
  columns: readonly number[],
  unique = false,
): { table: TableDef; id: number } {
  const index: IndexDef = {
    id: table.next,
    name: null,
    unique,
    method: null,
    parts: columns.map((column) => ({ column, expr: null, desc: false })),
    where: null,
    note: null,
  };

  return {
    table: withParts(
      { ...table, next: table.next + 1 },
      [...indexesOf(table), index],
      checksOf(table),
    ),
    id: index.id,
  };
}

/**
 * updateIndex
 *
 * Args:    table: a definition; id: an index's; patch: the fields changed
 * Returns: the table with the index changed (an empty name or condition is none)
 */
export function updateIndex(
  table: TableDef,
  id: number,
  patch: Partial<Omit<IndexDef, 'id'>>,
): TableDef {
  const indexes = indexesOf(table).map((index) => {
    if (index.id !== id) {
      return index;
    }

    const next = { ...index, ...patch };
    next.name = strOrNull(next.name?.trim());
    next.where = strOrNull(next.where?.trim());
    next.note = strOrNull(next.note);
    return next;
  });

  return withParts(table, indexes, checksOf(table));
}

/**
 * removeIndex
 *
 * Args:    table: a definition; id: an index's
 * Returns: the table without it
 */
export function removeIndex(table: TableDef, id: number): TableDef {
  return withParts(
    table,
    indexesOf(table).filter((index) => index.id !== id),
    checksOf(table),
  );
}

/**
 * addCheck
 *
 * Args:    table: a definition; expr: its expression ('' to be written)
 * Returns: the table with the check added at the end, and its id
 */
export function addCheck(table: TableDef, expr = ''): { table: TableDef; id: number } {
  const check: CheckDef = { id: table.next, name: null, expr, note: null };

  return {
    table: withParts({ ...table, next: table.next + 1 }, indexesOf(table), [
      ...checksOf(table),
      check,
    ]),
    id: check.id,
  };
}

/**
 * updateCheck
 *
 * Args:    table: a definition; id: a check's; patch: the fields changed
 * Returns: the table with the check changed (an empty name is automatic)
 */
export function updateCheck(
  table: TableDef,
  id: number,
  patch: Partial<Omit<CheckDef, 'id'>>,
): TableDef {
  const checks = checksOf(table).map((check) => {
    if (check.id !== id) {
      return check;
    }

    const next = { ...check, ...patch };
    next.name = strOrNull(next.name?.trim());
    next.note = strOrNull(next.note);
    return next;
  });

  return withParts(table, indexesOf(table), checks);
}

/**
 * removeCheck
 *
 * Args:    table: a definition; id: a check's
 * Returns: the table without it
 */
export function removeCheck(table: TableDef, id: number): TableDef {
  return withParts(
    table,
    indexesOf(table),
    checksOf(table).filter((check) => check.id !== id),
  );
}

/**
 * withoutColumns
 *
 * Args:    table: a definition whose columns `ids` were removed
 * Returns: the table with those columns taken out of its indexes, an index left with no part
 *          deleted (the spec's item 6)
 */
export function withoutColumns(table: TableDef, ids: readonly number[]): TableDef {
  if (indexesOf(table).length === 0) {
    return table;
  }

  const removed = new Set(ids);
  const indexes = indexesOf(table).flatMap((index) => {
    const parts = index.parts.filter((part) => part.column === null || !removed.has(part.column));

    if (parts.length === index.parts.length) {
      return [index];
    }

    return parts.length > 0 ? [{ ...index, parts }] : [];
  });

  return withParts(table, indexes, checksOf(table));
}

/**
 * renameColumn
 *
 * Args:    table: a definition; id: a column's; name: its new name
 * Returns: the table with the column renamed and its old name replaced in the table's
 *          expressions: the checks, the generations, the indexes' expressions and conditions, the
 *          columns' own checks (the spec's item 5)
 */
export function renameColumn(table: TableDef, id: number, name: string): TableDef {
  const old = table.columns.find((column) => column.id === id)?.name;

  if (old === undefined || old === name) {
    return table;
  }

  const swap = (expr: string): string => (old === '' ? expr : renameInExpression(expr, old, name));
  const columns = table.columns.map((column): ColumnDef => {
    const renamed = column.id === id ? { ...column, name } : { ...column };

    if (renamed.check !== null) {
      renamed.check = swap(renamed.check);
    }

    if (renamed.generated) {
      renamed.generated = { ...renamed.generated, expr: swap(renamed.generated.expr) };
    }

    return renamed;
  });
  const indexes = indexesOf(table).map((index) => ({
    ...index,
    parts: index.parts.map((part) =>
      part.expr === null ? part : { ...part, expr: swap(part.expr) },
    ),
    where: index.where === null ? null : swap(index.where),
  }));
  const checks = checksOf(table).map((check) => ({ ...check, expr: swap(check.expr) }));

  return withParts({ ...table, columns }, indexes, checks);
}
