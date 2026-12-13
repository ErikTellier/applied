// A column's type as the side panel edits it (docs/specs/database-editor.md, item 12): its name,
// its parameters (a length for varchar and char, a precision and scale for numeric and decimal)
// and whether it is an array, read from the text written in the definition and written back;
// which types are integers (auto-increment is theirs alone); and the type combobox's options,
// the dialect's types and the page's enums filtered by what is typed. Pure, so it is tested
// without a DOM.
import { DIALECT_TYPES } from '../../diagrams/columns.js';

/**
 * ColumnType
 *
 * Usage:  a type taken apart: its base name as written (`varchar`), its length, precision and
 * scale ('' for none), and whether it is an array (`text[]`).
 */
export interface ColumnType {
  base: string;
  length: string;
  precision: string;
  scale: string;
  array: boolean;
}

// `name`, `name(a)` or `name(a,b)`, then `[]` for an array
const TYPE = /^(.*?)\s*(?:\(\s*([^,)]*?)\s*(?:,\s*([^)]*?)\s*)?\))?\s*(\[\])?$/;

/** The types that take a length. */
export const LENGTH_TYPES: ReadonlySet<string> = new Set(['varchar', 'char']);
/** The types that take a precision and a scale. */
export const PRECISION_TYPES: ReadonlySet<string> = new Set(['numeric', 'decimal']);

const INTEGER_TYPES: ReadonlySet<string> = new Set([
  'int',
  'integer',
  'smallint',
  'bigint',
  'tinyint',
  'mediumint',
  'serial',
  'bigserial',
]);

/** The dialects whose columns may be arrays. */
const ARRAY_DIALECTS: ReadonlySet<string> = new Set(['postgresql']);

/**
 * parseType
 *
 * Args:    type: a column's type as written
 * Returns: its parts; a length is a type's single parameter, a precision and scale its two
 */
export function parseType(type: string): ColumnType {
  const match = TYPE.exec(type.trim());
  const base = match?.[1] ?? type.trim();
  const first = match?.[2] ?? '';
  const second = match?.[3];
  const takesLength = LENGTH_TYPES.has(base.toLowerCase());

  return {
    base,
    length: second === undefined && takesLength ? first : '',
    precision: takesLength ? '' : first,
    scale: second ?? '',
    array: match?.[4] !== undefined,
  };
}

/**
 * writeType
 *
 * Args:    type: a type's parts
 * Returns: its text: the parameters the base type takes, the array's brackets
 */
export function writeType(type: ColumnType): string {
  const base = type.base.trim();
  const lower = base.toLowerCase();
  let params = '';

  if (LENGTH_TYPES.has(lower) && type.length !== '') {
    params = `(${type.length})`;
  } else if (!LENGTH_TYPES.has(lower) && type.precision !== '') {
    params = type.scale === '' ? `(${type.precision})` : `(${type.precision},${type.scale})`;
  }

  return base === '' ? '' : `${base}${params}${type.array ? '[]' : ''}`;
}

/**
 * isIntegerType
 *
 * Args:    type: a column's type as written
 * Returns: whether it is an integer type, the only ones an auto-increment is offered for
 */
export function isIntegerType(type: string): boolean {
  const { base, array } = parseType(type);

  return !array && INTEGER_TYPES.has(base.toLowerCase());
}

/**
 * hasArrays
 *
 * Args:    dialect: the page's dialect id
 * Returns: whether its columns may be arrays (PostgreSQL's)
 */
export function hasArrays(dialect: string): boolean {
  return ARRAY_DIALECTS.has(dialect);
}

/** A type the combobox offers: its name, and the enum's key when it is one of the page's enums. */
export interface TypeOption {
  name: string;
  enumKey?: string;
}

/**
 * typeOptions
 *
 * Args:    dialect: the page's; enums: the page's (key, name); typed: the text in the field
 * Returns: the dialect's types then the enums: the one named exactly by what is typed, those
 *          starting with it, then those containing it; every one when nothing is typed
 */
export function typeOptions(
  dialect: string,
  enums: readonly { key: string; name: string }[],
  typed: string,
): TypeOption[] {
  const all: TypeOption[] = [
    ...(DIALECT_TYPES[dialect] ?? DIALECT_TYPES['generic'] ?? []).map((name) => ({ name })),
    ...enums.map(({ key, name }) => ({ name, enumKey: key })),
  ];
  const query = parseType(typed).base.toLowerCase();

  if (query === '') {
    return all;
  }

  const name = (option: TypeOption): string => option.name.toLowerCase();
  const exact = all.filter((option) => name(option) === query);
  const starting = all.filter((option) => name(option) !== query && name(option).startsWith(query));
  const containing = all.filter(
    (option) => !name(option).startsWith(query) && name(option).includes(query),
  );

  return [...exact, ...starting, ...containing];
}
