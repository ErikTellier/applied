// A Database page's definitions (docs/specs/database-editor.md): read and written back as the
// shared fixtures say, and the pure edits on a table (add, change, move, remove columns).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addColumn,
  blankColumn,
  moveColumnTo,
  moveColumns,
  newTableDef,
  readEnum,
  readRelation,
  readTable,
  removeColumns,
  updateColumn,
  withRuleIgnored,
  writeEnum,
  writeRelation,
  writeTable,
  type TableDef,
  endMinimum,
  pairsOf,
  withPairs,
} from '../../src/diagrams/database-model.js';
import { enumSize, flagsOf, rowAt, rowTop, tableSize } from '../../src/diagrams/database-layout.js';

interface Fixtures {
  tables: { text: string; table: unknown; canonical: string }[];
  notTables: string[];
  enums: { text: string; enum: unknown; canonical: string }[];
  relations: { text: string; relation: unknown; canonical: string }[];
  endMinimums: {
    table: string;
    relation: { from: number; to: number; more?: [number, number][] };
    minimum: number;
  }[];
  ignores: {
    kind: 'table' | 'enum' | 'relation';
    text: string;
    canonical: string;
    ignore: string[];
    columns?: Record<string, string[]>;
  }[];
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

  it('gives the pairs of a relation in order and sets them back', () => {
    const relation = readRelation('{"from":2,"to":1,"more":[[3,2],[4,5]]}');
    expect(pairsOf(relation)).toEqual([
      [2, 1],
      [3, 2],
      [4, 5],
    ]);
    expect(withPairs(relation, [[7, 8]])).toEqual({ ...relation, from: 7, to: 8, more: undefined });
    expect(
      pairsOf(
        withPairs(relation, [
          [1, 2],
          [3, 4],
        ]),
      ),
    ).toEqual([
      [1, 2],
      [3, 4],
    ]);
  });

  it('derives the minimum at the end from the foreign key as the fixtures say', () => {
    for (const { table, relation, minimum } of fixtures.endMinimums) {
      expect(endMinimum(readTable(table), relation), JSON.stringify(relation)).toBe(minimum);
    }
  });
});

describe('the design checks ignored (docs/specs/database-design-checks.md)', () => {
  it('reads and writes them as the fixtures say, last and only when there is one', () => {
    for (const { kind, text, canonical, ignore, columns } of fixtures.ignores) {
      if (kind === 'table') {
        const table = readTable(text);
        expect(table?.ignore ?? []).toEqual(ignore);

        for (const column of table?.columns ?? []) {
          expect(column.ignore ?? []).toEqual(columns?.[String(column.id)]);
        }

        expect(table && writeTable(table)).toBe(canonical);
      } else if (kind === 'enum') {
        const enumeration = readEnum(text);
        expect(enumeration?.ignore ?? []).toEqual(ignore);
        expect(enumeration && writeEnum(enumeration)).toBe(canonical);
      } else {
        const relation = readRelation(text);
        expect(relation.ignore ?? []).toEqual(ignore);
        expect(writeRelation(relation)).toBe(canonical);
      }
    }
  });

  it('adds and takes out a rule', () => {
    expect(withRuleIgnored(undefined, 'naming', true)).toEqual(['naming']);
    expect(withRuleIgnored(['naming'], 'fk-index', true)).toEqual(['fk-index', 'naming']);
    expect(withRuleIgnored(['naming'], 'naming', false)).toBeUndefined();
  });
});

describe('the edits on a table', () => {
  const table = newTableDef('orders');

  it('starts a table with its id key, an integer with identity', () => {
    expect(table.columns).toEqual([
      expect.objectContaining({
        id: 1,
        name: 'id',
        type: 'integer',
        pk: true,
        notNull: true,
        increment: 'identity',
      }),
    ]);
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

describe('the blocks sizes', () => {
  // Every character 7 wide, whatever the font
  const measure = (text: string): number => text.length * 7;

  it('sizes a table from its rows: 280 at least, on the grid of 8', () => {
    const table = newTableDef('orders');
    expect(tableSize(table, measure)).toEqual({ width: 280, height: 2 + 44 + 20 + 34 });

    const wide = addColumn(table, undefined, 'a_very_long_column_name_indeed', 'timestamptz').table;
    const size = tableSize(updateColumn(wide, 2, { notNull: true, check: 'x' }), measure);
    // 20 + 22 + 10 + 210 + 10 + (14+10 + 4 + 14+10) + 10 + 77, then 18 around, up to a multiple of 8
    expect(size.width).toBe(432);
    expect(size.height).toBe(2 + 44 + 20 + 34 * 2 + 2);
  });

  it('sizes an enum and finds the row under a point', () => {
    expect(enumSize({ name: 'e', values: [{ name: 'a', note: null }] }, measure).height).toBe(
      2 + 44 + 20 + 30,
    );
    expect(
      flagsOf({ ...blankColumn(1, 'n', 'integer'), increment: 'identity', notNull: true }),
    ).toEqual(['AI', 'NN']);
    expect(rowAt(rowTop(0) + 1, 3)).toBe(0);
    expect(rowAt(rowTop(2) + 33, 3)).toBe(2);
    expect(rowAt(rowTop(1) - 1, 3)).toBe(-1);
    expect(rowAt(10, 3)).toBe(-1);
    expect(rowAt(rowTop(3) + 1, 3)).toBe(-1);
  });
});

// The blocks' sizes the server gives (packages/contracts/fixtures/database-sizes.json): the
// heights exactly, the content's width within the fonts' difference, at every detail level
// (docs/specs/database-detail-levels.md)
describe('the shared sizes', () => {
  const sizes = JSON.parse(
    readFileSync(
      new URL('../../../../packages/contracts/fixtures/database-sizes.json', import.meta.url),
      'utf8',
    ),
  ) as {
    tables: { text: string; height: number }[];
    enums: { text: string; height: number }[];
  };
  // An estimate of Inter's widths: the heights do not depend on them
  const measure = (text: string): number => text.length * 7;

  it('gives every case its height, the levels included', () => {
    for (const { text, height } of sizes.tables) {
      const table = readTable(text);
      expect(table && tableSize(table, measure).height, text).toBe(height);
    }

    for (const { text, height } of sizes.enums) {
      const enumeration = readEnum(text);
      expect(enumeration && enumSize(enumeration, measure).height, text).toBe(height);
    }
  });
});
