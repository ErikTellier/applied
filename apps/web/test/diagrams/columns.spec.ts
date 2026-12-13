// A Database page's column lines (docs/specs/diagram-pages.md, item 11): read as the shared
// fixtures say, written back tidy, a flag toggled with the rest of the line kept.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { baseType, columnLine, parseColumn, toggledLine } from '../../src/diagrams/columns.js';

const fixtures = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/columns.json', import.meta.url),
    'utf8',
  ),
) as { cases: { line: string; column: Record<string, unknown> }[] };

describe('parseColumn', () => {
  it.each(fixtures.cases)('reads "$line" as the fixtures say', ({ line, column }) => {
    expect(parseColumn(line)).toEqual(column);
  });
});

describe('columnLine', () => {
  it('writes a column back so it reads the same', () => {
    for (const { line } of fixtures.cases) {
      const column = parseColumn(line);

      expect(parseColumn(columnLine(column))).toEqual(column);
    }
  });
});

describe('toggledLine', () => {
  it('sets and unsets a flag, the note kept', () => {
    expect(toggledLine('email text -- receipts', 'unique', true)).toBe(
      'email text unique -- receipts',
    );
    expect(toggledLine('email text unique', 'unique', false)).toBe('email text');
  });

  it('never leaves a key that may be null', () => {
    expect(toggledLine('id uuid null', 'pk', true)).toBe('id uuid pk');
    // Let be null, a key is no longer one
    expect(toggledLine('id uuid pk', 'notNull', false)).toBe('id uuid');
    expect(toggledLine('email text', 'notNull', true)).toBe('email text not null');
    expect(toggledLine('email text not null', 'notNull', false)).toBe('email text');
    // A key that stops being one stays not null
    expect(toggledLine('id uuid pk', 'pk', false)).toBe('id uuid not null');
  });
});

describe('baseType', () => {
  it('takes off a size, brackets and a question mark', () => {
    expect(baseType('VARCHAR(80)')).toBe('varchar');
    expect(baseType('int[]')).toBe('int');
    expect(baseType('text?')).toBe('text');
  });
});
