// A Database page's column line (docs/specs/diagram-pages.md, item 11): written as text, so it is
// typed fast and read alike by people and agents: `name type [flags] [-- note]`, separated by
// spaces. The flags are `pk`, `unique`, `not null` (a column may be null unless it says so or is
// a key; `null` says the default), `default <value>`, `increment` and `check <expression>`
// (docs/specs/database-tables.md, item 5). The same reading is written in Rust for the page's rules
// (crates/applied-server/src/diagram_rules/columns.rs); the shared fixtures
// (packages/contracts/fixtures/columns.json) hold the cases both test suites check.

/**
 * Column
 *
 * Usage:  a column line read: its name and type ('' when the line has none), its flags, its
 * default's text ('' for none) and its note ('' for none).
 */
export interface Column {
  name: string;
  type: string;
  pk: boolean;
  unique: boolean;
  null: boolean;
  default: string;
  increment: boolean;
  check: string;
  note: string;
}

/**
 * parseColumn
 *
 * Args:    line: a column's text, as typed
 * Returns: the column it says. The first word is the name, the second the type (a type with
 *          parentheses, `numeric(10, 2)`, may hold spaces inside them); then the flags, in any
 *          order, a word not a flag being ignored; `default` and `check` take the word after
 *          them (a quoted value or a parenthesised expression may hold spaces); `null` is true
 *          unless the column is a key or says `not null`; `--` starts the note
 */
export function parseColumn(line: string): Column {
  const column: Column = {
    name: '',
    type: '',
    pk: false,
    unique: false,
    null: false,
    default: '',
    increment: false,
    check: '',
    note: '',
  };
  let nullWritten: boolean | undefined;
  const firstLine = line.split('\n')[0] ?? '';
  const noteAt = firstLine.indexOf('--');
  const body = noteAt >= 0 ? firstLine.slice(0, noteAt) : firstLine;
  column.note = noteAt >= 0 ? firstLine.slice(noteAt + 2).trim() : '';
  const words = splitWords(body);
  column.name = words[0] ?? '';
  column.type = words[1] ?? '';

  for (let i = 2; i < words.length; i += 1) {
    const word = (words[i] ?? '').toLowerCase();

    if (word === 'pk' || word === 'primary') {
      column.pk = true;
    } else if (word === 'unique') {
      column.unique = true;
    } else if (word === 'null') {
      nullWritten = true;
    } else if (word === 'not' && (words[i + 1] ?? '').toLowerCase() === 'null') {
      nullWritten = false;
      i += 1;
    } else if (word === 'check') {
      column.check = words[i + 1] ?? '';
      i += 1;
    } else if (word === 'increment') {
      column.increment = true;
    } else if (word === 'default') {
      column.default = words[i + 1] ?? '';
      i += 1;
    }
  }

  // A key is never null; another column may be, unless its line says `not null`
  column.null = column.pk ? false : (nullWritten ?? true);

  return column;
}

// The line's words: split at spaces, but not inside parentheses nor quotes
function splitWords(text: string): string[] {
  const words: string[] = [];
  let word = '';
  let depth = 0;
  let quote = '';

  for (const char of text) {
    if (quote !== '') {
      word += char;

      if (char === quote) {
        quote = '';
      }
    } else if (char === "'" || char === '"') {
      quote = char;
      word += char;
    } else if (char === '(') {
      depth += 1;
      word += char;
    } else if (char === ')') {
      depth = Math.max(0, depth - 1);
      word += char;
    } else if (/\s/.test(char) && depth === 0) {
      if (word !== '') {
        words.push(word);
        word = '';
      }
    } else {
      word += char;
    }
  }

  if (word !== '') {
    words.push(word);
  }

  return words;
}

/**
 * columnLine
 *
 * Args:    column: a column
 * Returns: its line, as parseColumn reads it back: the flags in a fixed order, the note last.
 *          Used when a command changes a flag, so the line the user sees again is tidy
 */
export function columnLine(column: Column): string {
  const parts = [column.name, column.type];

  if (column.pk) {
    parts.push('pk');
  }

  if (column.unique) {
    parts.push('unique');
  }

  if (!column.null && !column.pk) {
    parts.push('not', 'null');
  }

  if (column.increment) {
    parts.push('increment');
  }

  if (column.default !== '') {
    parts.push('default', column.default);
  }

  if (column.check !== '') {
    parts.push('check', column.check);
  }

  const line = parts.filter((part) => part !== '').join(' ');

  return column.note === '' ? line : `${line} -- ${column.note}`;
}

/**
 * The flags a command of the Column tab toggles. `notNull` is said in the line, since a column may
 * be null unless it says `not null` (docs/specs/database-tables.md, item 5).
 */
export type ColumnFlag = 'pk' | 'unique' | 'notNull' | 'increment';

/**
 * toggledLine
 *
 * Args:    line: a column's text; flag: the flag toggled; on: whether it is set (else unset)
 * Returns: the line with the flag set or unset, its other words kept. A key is never null:
 *          setting a key sets not null, and a column let be null is no key; a key that stops being
 *          one stays not null, written so
 */
export function toggledLine(line: string, flag: ColumnFlag, on: boolean): string {
  const column = parseColumn(line);

  if (flag === 'notNull') {
    column.null = !on;

    if (!on) {
      column.pk = false;
    }
  } else {
    column[flag] = on;

    if (on && flag === 'pk') {
      column.null = false;
    }
  }

  return columnLine(column);
}

/** The types each dialect offers and checks; an enum's name counts as a type too. */
export const DIALECT_TYPES: Readonly<Record<string, readonly string[]>> = {
  generic: [
    'int',
    'bigint',
    'smallint',
    'decimal',
    'numeric',
    'float',
    'double',
    'real',
    'bool',
    'boolean',
    'char',
    'varchar',
    'text',
    'date',
    'time',
    'timestamp',
    'datetime',
    'uuid',
    'json',
    'blob',
    'binary',
  ],
  postgresql: [
    'smallint',
    'integer',
    'int',
    'bigint',
    'serial',
    'bigserial',
    'numeric',
    'decimal',
    'real',
    'double',
    'money',
    'boolean',
    'bool',
    'char',
    'varchar',
    'text',
    'bytea',
    'date',
    'time',
    'timetz',
    'timestamp',
    'timestamptz',
    'interval',
    'uuid',
    'json',
    'jsonb',
    'inet',
    'cidr',
    'xml',
  ],
  mysql: [
    'tinyint',
    'smallint',
    'mediumint',
    'int',
    'integer',
    'bigint',
    'decimal',
    'numeric',
    'float',
    'double',
    'bit',
    'bool',
    'boolean',
    'char',
    'varchar',
    'tinytext',
    'text',
    'mediumtext',
    'longtext',
    'binary',
    'varbinary',
    'blob',
    'longblob',
    'date',
    'time',
    'datetime',
    'timestamp',
    'year',
    'json',
    'enum',
  ],
  sqlite: ['integer', 'int', 'real', 'text', 'blob', 'numeric', 'boolean', 'date', 'datetime'],
};

/**
 * baseType
 *
 * Args:    type: a column's type as written
 * Returns: the type's name alone, lower case: its size or precision, an array's brackets and a
 *          `?` taken off (`varchar(80)` → `varchar`, `int[]` → `int`)
 */
export function baseType(type: string): string {
  return type.toLowerCase().replace(/\(.*$/, '').replace(/\[\]$/, '').replace(/\?$/, '').trim();
}
