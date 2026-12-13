// A Database page's definitions (docs/specs/database-editor.md): read and written back as the
// shared fixtures say, and the pure edits on a table (add, change, move, remove columns).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addColumn,
  idType,
  moveColumnTo,
  moveColumns,
  newTableDef,
  readEnum,
  readRelation,
  readTable,
  removeColumns,
  updateColumn,
  writeEnum,
  writeRelation,
  writeTable,
  type TableDef,
} from '../../src/diagrams/database-model.js';

interface Fixtures {
  tables: { text: string; table: unknown; canonical: string }[];
  notTables: string[];
  enums: { text: string; enum: unknown; canonical: string }[];
  relations: { text: string; relation: unknown; canonical: string }[];
}

const fixtures = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/database-definitions.json', import.meta.url),
    'utf8',
  ),
) as Fixtures;

describe('the definitions', () => {
  it('reads and writes the tables as the fixtures say', () => {
    for (const { text, table, canonical } of fixtures.tables) {
      const read = readTable(text);
      expect(read).toEqual(table);

      if (read !== undefined) {
        expect(writeTable(read)).toBe(canonical);
      }

      expect(readTable(canonical)).toEqual(table);
    }
  });

  it('reads no table from a text that is not one', () => {
    for (const text of fixtures.notTables) {
      expect(readTable(text)).toBeUndefined();
    }
  });

  it('reads and writes the enums and the relations', () => {
    for (const { text, enum: enumeration, canonical } of fixtures.enums) {
      expect(readEnum(text)).toEqual(enumeration);
      expect(writeEnum(readEnum(text) ?? { name: '', values: [] })).toBe(canonical);
    }

    for (const { text, relation, canonical } of fixtures.relations) {
      expect(readRelation(text)).toEqual(relation);
      expect(writeRelation(readRelation(text))).toBe(canonical);
    }
  });
});

describe('the edits on a table', () => {
  const table = newTableDef('orders', 'postgresql');

  it('starts a table with its id key of the dialect', () => {
    expect(table.columns).toEqual([
      expect.objectContaining({ id: 1, name: 'id', type: 'uuid', pk: true, notNull: true }),
    ]);
    expect(idType('mysql')).toEqual({ type: 'integer', increment: 'identity' });
    expect(idType('sqlite')).toEqual({ type: 'integer', increment: null });
  });

  it('adds columns with new ids, at the end or after one', () => {
    const one = addColumn(table);
    expect(one.id).toBe(2);
    expect(one.table.columns.map((column) => column.name)).toEqual(['id', 'column_1']);

    const two = addColumn(one.table, 1, 'customer_id', 'uuid');
    expect(two.table.columns.map((column) => column.id)).toEqual([1, 3, 2]);
    expect(two.table.next).toBe(4);
  });

  it('keeps a key not null and an auto-increment with no default', () => {
    const { table: added, id } = addColumn(table, undefined, 'n', 'integer');
    const keyed = updateColumn(added, id, { pk: true, notNull: false });
    expect(keyed.columns[1]).toEqual(expect.objectContaining({ pk: true, notNull: true }));

    const counted = updateColumn(updateColumn(added, id, { default: '5' }), id, {
      increment: 'identity',
    });
    expect(counted.columns[1]).toEqual(
      expect.objectContaining({ increment: 'identity', default: null }),
    );
  });

  it('moves columns together, never past an edge, and to a place', () => {
    let wide = table;

    for (const name of ['a', 'b', 'c']) {
      wide = addColumn(wide, undefined, name).table;
    }

    const names = (t: TableDef): string[] => t.columns.map((column) => column.name);
    expect(names(moveColumns(wide, [3, 4], -1))).toEqual(['id', 'b', 'c', 'a']);
    expect(names(moveColumns(wide, [1], -1))).toEqual(['id', 'a', 'b', 'c']);
    expect(names(moveColumnTo(wide, 4, 0))).toEqual(['c', 'id', 'a', 'b']);
    expect(names(removeColumns(wide, [2, 3]))).toEqual(['id', 'c']);
    expect(removeColumns(wide, [4]).next).toBe(5);
  });
});
