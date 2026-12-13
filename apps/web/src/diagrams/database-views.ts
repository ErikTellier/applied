// A Database page's views and schemas as data (docs/specs/database-schemas-views.md): a view is one
// brick whose text is its definition (its name, schema, query, the tables and views it reads, its
// columns), and each read is drawn as a light link, an arrow whose text names the read. Schemas are
// a name an object carries; this file also holds how names are written whole (`billing.invoices`),
// split, and found again from what a person or an agent typed, and the one reading the query gets:
// the names its words mention. The server reads the same forms (crates/applied-server/src/
// diagram_rules/views.rs); the shared fixtures (packages/contracts/fixtures/database-definitions.json
// and database-names.json) hold the cases both suites check.
import { DEFAULT_SCHEMA, DEFINITION_VERSION, schemaOf } from './database-model.js';

/** The longest query a view keeps, in characters. */
export const MAX_QUERY_LENGTH = 8000;

/** A view column's source: a column (its id) of the object one of the view's reads links to. */
export interface ViewSource {
  read: number;
  column: number;
}

/** A view's column: its id, name and type, its source (null when typed by hand) and its note. */
export interface ViewColumn {
  id: number;
  name: string;
  type: string;
  source: ViewSource | null;
  note: string | null;
}

/**
 * ViewRead
 *
 * Usage:  a table or a view a view reads: its id (from the view's counter, never reused) and the
 * full name its object had when the view was last saved, kept so a read whose object is gone can
 * still be named and pointed again.
 */
export interface ViewRead {
  id: number;
  name: string;
}

/**
 * ViewDef
 *
 * Usage:  a view's definition, its brick's text: its name and schema (absent: the default), whether
 * it is materialized, its note, its query as written, the next id to give (reads and columns share
 * it), its reads and its columns in order. Its colour is its brick's.
 */
export interface ViewDef {
  name: string;
  schema?: string;
  materialized: boolean;
  note: string | null;
  query: string;
  next: number;
  reads: ViewRead[];
  columns: ViewColumn[];
}

/** An object a name can find: a table, a view or an enum, by its live key. */
export interface NamedObject {
  key: string;
  kind: 'table' | 'view' | 'enum';
  name: string;
  schema?: string;
}

/** What a name typed finds: one object, several (it is ambiguous), or none. */
export type Resolved = { key: string } | { ambiguous: string[] } | { none: true };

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

function str(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function strOrNull(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null;
}

function int(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : fallback;
}

function readSource(value: unknown): ViewSource | null {
  if (typeof value !== 'object' || value === null) {
    return null;
  }

  const item = value as Record<string, unknown>;
  const read = int(item['read']);
  const column = int(item['column']);

  return read > 0 && column > 0 ? { read, column } : null;
}

/**
 * readView
 *
 * Args:    text: a view brick's text
 * Returns: its definition, or undefined when the text is not one (it needs its `query` and its
 *          `columns`). A read or a column with no id, or an id seen before, is left out; `next` is
 *          kept above every id
 */
export function readView(text: string): ViewDef | undefined {
  const value = record(text);

  if (value === undefined || !Array.isArray(value['columns']) || !('query' in value)) {
    return undefined;
  }

  const seen = new Set<number>();
  const reads: ViewRead[] = [];
  const columns: ViewColumn[] = [];

  for (const item of Array.isArray(value['reads']) ? (value['reads'] as unknown[]) : []) {
    const entry =
      typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
    const id = int(entry['id']);

    if (id > 0 && !seen.has(id)) {
      seen.add(id);
      reads.push({ id, name: str(entry['name']) });
    }
  }

  for (const item of value['columns'] as unknown[]) {
    const entry =
      typeof item === 'object' && item !== null ? (item as Record<string, unknown>) : {};
    const id = int(entry['id']);

    if (id > 0 && !seen.has(id)) {
      seen.add(id);
      columns.push({
        id,
        name: str(entry['name']),
        type: str(entry['type']),
        source: readSource(entry['source']),
        note: strOrNull(entry['note']),
      });
    }
  }

  const highest = Math.max(0, ...seen);
  const view: ViewDef = {
    name: str(value['name']),
    materialized: value['materialized'] === true,
    note: strOrNull(value['note']),
    query: str(value['query']),
    next: Math.max(int(value['next'], 1), highest + 1),
    reads,
    columns,
  };
  const schema = schemaOf(value['schema']);

  return schema === undefined ? view : { ...view, schema };
}

/**
 * writeView
 *
 * Args:    view: a definition
 * Returns: its canonical text: keys in a fixed order, no spaces, nulls written, `schema` last and
 *          only outside the default schema
 */
export function writeView(view: ViewDef): string {
  const schema = schemaOf(view.schema);

  return JSON.stringify({
    v: DEFINITION_VERSION,
    name: view.name,
    materialized: view.materialized,
    note: view.note,
    query: view.query,
    next: view.next,
    reads: view.reads.map((read) => ({ id: read.id, name: read.name })),
    columns: view.columns.map((column) => ({
      id: column.id,
      name: column.name,
      type: column.type,
      source: column.source === null ? null : { ...column.source },
      note: column.note,
    })),
    ...(schema === undefined ? {} : { schema }),
  });
}

/**
 * readViewLink
 *
 * Args:    text: a read link's text (an arrow of the role `view read`)
 * Returns: the id of the read it draws, 0 when the text names none
 */
export function readViewLink(text: string): number {
  return int(record(text)?.['read']);
}

/**
 * writeViewLink
 *
 * Args:    read: a read's id
 * Returns: the link's canonical text
 */
export function writeViewLink(read: number): string {
  return JSON.stringify({ v: DEFINITION_VERSION, read });
}

/**
 * newViewDef
 *
 * Args:    name: the view's name; schema: its schema (undefined: the default)
 * Returns: a view with no query, read or column, not materialized
 */
export function newViewDef(name: string, schema?: string): ViewDef {
  const view: ViewDef = {
    name,
    materialized: false,
    note: null,
    query: '',
    next: 1,
    reads: [],
    columns: [],
  };
  const kept = schemaOf(schema);

  return kept === undefined ? view : { ...view, schema: kept };
}

/**
 * inSchema
 *
 * Args:    definition: a table's, an enum's or a view's; schema: the schema to set
 * Returns: the definition in that schema, the key absent for the default one
 */
export function inSchema<T extends { schema?: string }>(definition: T, schema: unknown): T {
  const kept = schemaOf(schema);
  const rest = { ...definition };
  delete rest.schema;

  return kept === undefined ? rest : { ...rest, schema: kept };
}

/**
 * freeViewColumnName
 *
 * Args:    view: a definition; stem: the name's start
 * Returns: `<stem>_<n>`, the first n from 1 the view does not use
 */
export function freeViewColumnName(view: ViewDef, stem = 'column'): string {
  const taken = new Set(view.columns.map((column) => column.name));

  for (let n = 1; ; n += 1) {
    if (!taken.has(`${stem}_${String(n)}`)) {
      return `${stem}_${String(n)}`;
    }
  }
}

/**
 * addViewColumn
 *
 * Args:    view: a definition; after: the column the new one follows (undefined: at the end);
 *          name, type, source: the new column's
 * Returns: the view with the column added, and its id
 */
export function addViewColumn(
  view: ViewDef,
  after?: number,
  name?: string,
  type = '',
  source: ViewSource | null = null,
): { view: ViewDef; id: number } {
  const id = view.next;
  const column: ViewColumn = {
    id,
    name: name ?? freeViewColumnName(view),
    type,
    source,
    note: null,
  };
  const at = after === undefined ? -1 : view.columns.findIndex((item) => item.id === after);
  const columns = [...view.columns];
  columns.splice(at < 0 ? columns.length : at + 1, 0, column);

  return { view: { ...view, next: id + 1, columns }, id };
}

/**
 * updateViewColumn
 *
 * Args:    view: a definition; id: a column's; patch: the fields changed
 * Returns: the view with the column changed
 */
export function updateViewColumn(
  view: ViewDef,
  id: number,
  patch: Partial<Omit<ViewColumn, 'id'>>,
): ViewDef {
  return {
    ...view,
    columns: view.columns.map((column) => (column.id === id ? { ...column, ...patch } : column)),
  };
}

/**
 * moveViewColumns
 *
 * Args:    view: a definition; ids: the columns moved; delta: -1 up, +1 down
 * Returns: the view with those columns moved one place together; unchanged at an edge
 */
export function moveViewColumns(view: ViewDef, ids: readonly number[], delta: -1 | 1): ViewDef {
  const moved = new Set(ids);
  const columns = [...view.columns];
  const indexes = columns.flatMap((column, index) => (moved.has(column.id) ? [index] : []));

  if (indexes.length === 0) {
    return view;
  }

  if ((delta < 0 && indexes[0] === 0) || (delta > 0 && indexes.at(-1) === columns.length - 1)) {
    return view;
  }

  for (const index of delta < 0 ? indexes : [...indexes].reverse()) {
    const here = columns[index];
    const there = columns[index + delta];

    if (here !== undefined && there !== undefined) {
      columns[index] = there;
      columns[index + delta] = here;
    }
  }

  return { ...view, columns };
}

/**
 * moveViewColumnTo
 *
 * Args:    view: a definition; id: the column dragged; index: its place once moved
 * Returns: the view with the column at that place
 */
export function moveViewColumnTo(view: ViewDef, id: number, index: number): ViewDef {
  const column = view.columns.find((item) => item.id === id);

  if (column === undefined) {
    return view;
  }

  const columns = view.columns.filter((item) => item.id !== id);
  columns.splice(Math.max(0, Math.min(index, columns.length)), 0, column);

  return { ...view, columns };
}

/**
 * removeViewColumns
 *
 * Args:    view: a definition; ids: the columns removed
 * Returns: the view without them (`next` kept)
 */
export function removeViewColumns(view: ViewDef, ids: readonly number[]): ViewDef {
  const removed = new Set(ids);

  return { ...view, columns: view.columns.filter((column) => !removed.has(column.id)) };
}

/**
 * addRead
 *
 * Args:    view: a definition; name: the full name of the object read
 * Returns: the view with the read added, and its id
 */
export function addRead(view: ViewDef, name: string): { view: ViewDef; id: number } {
  const id = view.next;

  return { view: { ...view, next: id + 1, reads: [...view.reads, { id, name }] }, id };
}

/**
 * removeRead
 *
 * Args:    view: a definition; id: a read's
 * Returns: the view without the read; the columns sourced from it keep their name and type, their
 *          source cleared (the spec's item 9)
 */
export function removeRead(view: ViewDef, id: number): ViewDef {
  return {
    ...view,
    reads: view.reads.filter((read) => read.id !== id),
    columns: view.columns.map((column) =>
      column.source?.read === id ? { ...column, source: null } : column,
    ),
  };
}

/**
 * pointRead
 *
 * Args:    view: a definition; id: a read's; name: the full name of the object it now reads;
 *          columns: that object's columns
 * Returns: the view with the read renamed and its sourced columns kept on the new object: by
 *          column id when it has it, else by the view column's name, else left (a problem)
 */
export function pointRead(
  view: ViewDef,
  id: number,
  name: string,
  columns: readonly { id: number; name: string }[],
): ViewDef {
  const ids = new Set(columns.map((column) => column.id));
  const byName = new Map(columns.map((column) => [column.name.toLowerCase(), column.id]));

  return {
    ...view,
    reads: view.reads.map((read) => (read.id === id ? { id, name } : read)),
    columns: view.columns.map((column) => {
      if (column.source?.read !== id || ids.has(column.source.column)) {
        return column;
      }

      const found = byName.get(column.name.toLowerCase());

      return found === undefined ? column : { ...column, source: { read: id, column: found } };
    }),
  };
}

/**
 * columnsFrom
 *
 * Args:    view: a definition; read: a read's id; columns: the columns of its object to add
 * Returns: the view with a sourced column for each one it does not source yet, named and typed as
 *          its source, at the end
 */
export function columnsFrom(
  view: ViewDef,
  read: number,
  columns: readonly { id: number; name: string; type: string }[],
): ViewDef {
  const sourced = new Set(
    view.columns.flatMap((column) => (column.source?.read === read ? [column.source.column] : [])),
  );
  let next = view;

  for (const column of columns) {
    if (!sourced.has(column.id)) {
      const taken = next.columns.some((item) => item.name === column.name);
      next = addViewColumn(
        next,
        undefined,
        taken ? freeViewColumnName(next, column.name) : column.name,
        column.type,
        { read, column: column.id },
      ).view;
    }
  }

  return next;
}

/**
 * followSources
 *
 * Args:    view: a definition; typeOf: a source's type now, by read and column id (undefined
 *          when the source is gone)
 * Returns: the view with each sourced column typed as its source, or the same view when none
 *          changed (the spec's item 12)
 */
export function followSources(
  view: ViewDef,
  typeOf: (read: number, column: number) => string | undefined,
): ViewDef {
  let changed = false as boolean;
  const columns = view.columns.map((column) => {
    if (column.source === null) {
      return column;
    }

    const type = typeOf(column.source.read, column.source.column);

    if (type === undefined || type === column.type) {
      return column;
    }

    changed = true;
    return { ...column, type };
  });

  return changed ? { ...view, columns } : view;
}

/**
 * refreshReadNames
 *
 * Args:    view: a definition; nameOf: the full name of a read's object now (undefined: gone)
 * Returns: the view with each linked read's name written again, or the same view when none
 *          changed (a read's name is its object's last one, item 11)
 */
export function refreshReadNames(
  view: ViewDef,
  nameOf: (read: number) => string | undefined,
): ViewDef {
  let changed = false as boolean;
  const reads = view.reads.map((read) => {
    const name = nameOf(read.id);

    if (name === undefined || name === read.name) {
      return read;
    }

    changed = true;
    return { ...read, name };
  });

  return changed ? { ...view, reads } : view;
}

/**
 * fullName
 *
 * Args:    schema: an object's schema (undefined: the default); name: its name
 * Returns: the name as a reader sees it: `schema.name` outside the default schema, `name` in it
 */
export function fullName(schema: string | undefined, name: string): string {
  return schema === undefined ? name : `${schema}.${name}`;
}

/**
 * splitName
 *
 * Args:    text: a name typed, maybe with its schema (`billing.payments`)
 * Returns: its schema (undefined for none or the default) and its name; split at the first dot
 */
export function splitName(text: string): { schema?: string; name: string } {
  const trimmed = text.trim();
  const dot = trimmed.indexOf('.');

  if (dot < 0) {
    return { name: trimmed };
  }

  const schema = schemaOf(trimmed.slice(0, dot));
  const name = trimmed.slice(dot + 1).trim();

  return schema === undefined ? { name } : { schema, name };
}

/**
 * resolveName
 *
 * Args:    objects: the page's; text: a name typed (`invoices`, `billing.invoices`, `public.x`);
 *          kinds: the kinds it may name (all when undefined)
 * Returns: the object it names, case aside. A bare name is the only object so named, else the
 *          default schema's; several in other schemas are ambiguous (their full names listed)
 */
export function resolveName(
  objects: readonly NamedObject[],
  text: string,
  kinds?: readonly NamedObject['kind'][],
): Resolved {
  const allowed = objects.filter((item) => kinds === undefined || kinds.includes(item.kind));
  const trimmed = text.trim();
  const lower = (value: string): string => value.toLowerCase();

  if (trimmed.includes('.')) {
    const { schema, name } = splitName(trimmed);
    const found = allowed.find(
      (item) =>
        lower(item.name) === lower(name) &&
        lower(item.schema ?? DEFAULT_SCHEMA) === lower(schema ?? DEFAULT_SCHEMA),
    );

    return found === undefined ? { none: true } : { key: found.key };
  }

  const named = allowed.filter((item) => lower(item.name) === lower(trimmed));
  const [only] = named;

  if (only === undefined) {
    return { none: true };
  }

  if (named.length === 1) {
    return { key: only.key };
  }

  const inDefault = named.filter((item) => item.schema === undefined);
  const [chosen] = inDefault;

  return inDefault.length === 1 && chosen !== undefined
    ? { key: chosen.key }
    : { ambiguous: named.map((item) => fullName(item.schema, item.name)).sort() };
}

/**
 * typeBase
 *
 * Args:    type: a column's type as written (`status[]`, `billing.status`, `varchar(80)`)
 * Returns: the name it starts with, its parameters and array marks taken off
 */
export function typeBase(type: string): string {
  return type
    .trim()
    .replace(/\[\]$/u, '')
    .replace(/\(.*\)$/u, '')
    .trim();
}

/**
 * resolveEnum
 *
 * Args:    enums: the page's enums; schema: the schema of the column's table or view; type: the
 *          column's type
 * Returns: the enum the type names: `s.name` the one in s; a bare name the one in the column's own
 *          schema, else in the default schema (item 5)
 */
export function resolveEnum(
  enums: readonly NamedObject[],
  schema: string | undefined,
  type: string,
): string | undefined {
  const base = typeBase(type).toLowerCase();
  const inSchema = (wanted: string | undefined, name: string): NamedObject | undefined =>
    enums.find(
      (item) =>
        item.kind === 'enum' &&
        item.name.toLowerCase() === name &&
        (item.schema ?? DEFAULT_SCHEMA).toLowerCase() === (wanted ?? DEFAULT_SCHEMA).toLowerCase(),
    );

  if (base.includes('.')) {
    const { schema: named, name } = splitName(base);
    return inSchema(named, name.toLowerCase())?.key;
  }

  return (inSchema(schema, base) ?? inSchema(undefined, base))?.key;
}

/**
 * enumTypeName
 *
 * Args:    enums: the page's enums; target: the enum picked; schema: the column's schema
 * Returns: the shortest type naming that enum from a column of that schema
 */
export function enumTypeName(
  enums: readonly NamedObject[],
  target: NamedObject,
  schema: string | undefined,
): string {
  return resolveEnum(enums, schema, target.name) === target.key
    ? target.name
    : `${target.schema ?? DEFAULT_SCHEMA}.${target.name}`;
}

function identStart(c: string | undefined): boolean {
  return c !== undefined && /^[A-Za-z_]$/u.test(c);
}

function identPart(c: string | undefined): boolean {
  return c !== undefined && /^[A-Za-z0-9_$]$/u.test(c);
}

function blank(c: string | undefined): boolean {
  return c !== undefined && /^\s$/u.test(c);
}

// One part of a word at `at`: a quoted name or an identifier, and where it ends
function partAt(chars: readonly string[], at: number): [string, number] | undefined {
  if (chars[at] === '"') {
    const close = chars.indexOf('"', at + 1);
    return close > at + 1 ? [chars.slice(at + 1, close).join(''), close + 1] : undefined;
  }

  if (!identStart(chars[at])) {
    return undefined;
  }

  let end = at + 1;

  while (identPart(chars[end])) {
    end += 1;
  }

  return [chars.slice(at, end).join(''), end];
}

/**
 * queryWords
 *
 * Args:    query: a view's query
 * Returns: its words as dotted parts, quotes taken off, string literals and comments left out:
 *          the only reading the query gets (item 17). A scanner, the same as the server's
 *          query_words, so both find the same words
 */
export function queryWords(query: string): string[][] {
  // Code points, so a quoted name in any script stays whole; the words are compared as text
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  const chars = [...query];
  const words: string[][] = [];
  let at = 0;

  while (at < chars.length) {
    const here = chars[at];
    const next = chars[at + 1];

    if (here === "'") {
      at += 1;

      while (at < chars.length) {
        if (chars[at] === "'") {
          if (chars[at + 1] === "'") {
            at += 2;
            continue;
          }

          break;
        }

        at += 1;
      }

      at += 1;
    } else if (here === '-' && next === '-') {
      while (at < chars.length && chars[at] !== '\n') {
        at += 1;
      }
    } else if (here === '/' && next === '*') {
      at += 2;

      while (at < chars.length && !(chars[at] === '*' && chars[at + 1] === '/')) {
        at += 1;
      }

      at += 2;
    } else {
      const first = partAt(chars, at);

      if (first !== undefined) {
        const parts = [first[0]];
        at = first[1];

        for (;;) {
          let look = at;

          while (blank(chars[look])) {
            look += 1;
          }

          if (chars[look] !== '.') {
            break;
          }

          look += 1;

          while (blank(chars[look])) {
            look += 1;
          }

          const part = partAt(chars, look);

          if (part === undefined) {
            at = look;
            break;
          }

          parts.push(part[0]);
          at = part[1];
        }

        words.push(parts);
      } else if (here === '"') {
        // An unclosed quote: the rest is not a name
        break;
      } else {
        at += 1;
      }
    }
  }

  return words;
}

/**
 * queryNames
 *
 * Args:    query: a view's query; objects: the page's tables and views
 * Returns: the keys of those its words name, in the order first named: `schema.name` exactly,
 *          or a bare first part as resolveName finds it (so `invoices.total` names invoices)
 */
export function queryNames(query: string, objects: readonly NamedObject[]): string[] {
  const named = new Set<string>();
  const readable = objects.filter((item) => item.kind !== 'enum');

  for (const parts of queryWords(query)) {
    const [first, second] = parts;

    if (first === undefined) {
      continue;
    }

    const whole: Resolved =
      second === undefined ? { none: true } : resolveName(readable, `${first}.${second}`);
    const found = 'key' in whole ? whole : resolveName(readable, first);

    if ('key' in found) {
      named.add(found.key);
    }
  }

  return [...named];
}
