// A table's indexes, checks and generated columns (docs/specs/database-indexes.md): the
// expressions' names and renames as the shared fixtures say, the automatic names, the footer's
// summary, the edits (a column renamed or deleted followed), and the index that serves a lookup.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addCheck,
  addIndex,
  autoCheckName,
  autoIndexName,
  checksOf,
  coveringIndex,
  expressionNames,
  footerSummary,
  indexesOf,
  indexParts,
  isIndexed,
  removeCheck,
  removeIndex,
  renameColumn,
  renameInExpression,
  updateCheck,
  updateIndex,
} from '../../src/diagrams/database-indexes.js';
import { flagsOf, tableSize } from '../../src/diagrams/database-layout.js';
import {
  addColumn,
  newTableDef,
  readTable,
  removeColumns,
  updateColumn,
  writeTable,
  type TableDef,
} from '../../src/diagrams/database-model.js';

interface Expressions {
  names: { expr: string; names: string[] }[];
  renames: { expr: string; from: string; to: string; out: string }[];
}

const sizes = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/database-sizes.json', import.meta.url),
    'utf8',
  ),
) as { tables: { text: string; height: number }[] };

const expressions = JSON.parse(
  readFileSync(
    new URL('../../../../packages/contracts/fixtures/database-expressions.json', import.meta.url),
    'utf8',
  ),
) as Expressions;

// orders: id, customer_id, created_at, status
function orders(): TableDef {
  let table = newTableDef('orders');

  for (const [name, type] of [
    ['customer_id', 'integer'],
    ['created_at', 'timestamptz'],
    ['status', 'text'],
  ] as const) {
    table = addColumn(table, undefined, name, type).table;
  }

  return table;
}

describe('the expressions', () => {
  it('finds the names an expression uses, as the fixtures say', () => {
    for (const { expr, names } of expressions.names) {
      expect(expressionNames(expr), expr).toEqual(names);
    }
  });

  it('renames a column in an expression, as the fixtures say', () => {
    for (const { expr, from, to, out } of expressions.renames) {
      expect(renameInExpression(expr, from, to), expr).toBe(out);
    }
  });
});

describe('the indexes and checks', () => {
  it('adds an index on columns in their order, named automatically', () => {
    const { table, id } = addIndex(orders(), [2, 3]);
    const [index] = indexesOf(table);

    expect(id).toBe(5);
    expect(table.next).toBe(6);
    expect(index && autoIndexName(table, index)).toBe('orders_customer_id_created_at_idx');
    expect(isIndexed(table, 2)).toBe(true);
    expect(isIndexed(table, 4)).toBe(false);

    const unique = updateIndex(table, id, {
      unique: true,
      parts: [
        { column: 3, expr: null, desc: true },
        { column: null, expr: 'lower(status)', desc: false },
      ],
      where: ' status IS NOT NULL ',
    });
    const [changed] = indexesOf(unique);

    expect(changed && autoIndexName(unique, changed)).toBe('orders_created_at_expr_key');
    expect(changed && indexParts(unique, changed)).toBe(
      '(created_at DESC, lower(status)) WHERE status IS NOT NULL',
    );
  });

  it('writes nothing new for a table without them, and reads back what it writes', () => {
    const plain = orders();
    expect(writeTable(plain)).not.toContain('indexes');

    const { table } = addCheck(addIndex(plain, [2]).table, 'created_at < now()');
    expect(readTable(writeTable(table))).toEqual(table);
    expect(writeTable(removeCheck(removeIndex(table, 5), 6))).toBe(
      writeTable({ ...plain, next: 7 }),
    );
  });

  it('names checks by their place and sums the footer up', () => {
    let { table } = addCheck(orders(), 'a > 0');
    table = addCheck(table, 'b > 0').table;
    const [first, second] = checksOf(table);

    expect(first && autoCheckName(table, first)).toBe('orders_check');
    expect(second && autoCheckName(table, second)).toBe('orders_check1');
    expect(footerSummary(table)).toBe('2 checks');
    expect(footerSummary(addIndex(table, [2]).table)).toBe('1 index · 2 checks');
    expect(footerSummary(orders())).toBe('');
    expect(checksOf(updateCheck(table, 5, { name: ' positive ' }))[0]?.name).toBe('positive');
  });

  it('follows a column renamed into every expression, and a column deleted out of the indexes', () => {
    let table = addIndex(orders(), [2, 3]).table;
    table = addIndex(table, [2]).table;
    table = addCheck(table, 'created_at > now()').table;
    table = updateColumn(table, 4, { generated: { expr: 'created_at::text', stored: true } });
    table = updateIndex(table, 6, { where: 'created_at IS NULL' });

    const renamed = renameColumn(table, 3, 'placed_at');
    expect(renamed.columns[2]?.name).toBe('placed_at');
    expect(checksOf(renamed)[0]?.expr).toBe('placed_at > now()');
    expect(renamed.columns[3]?.generated?.expr).toBe('placed_at::text');
    expect(indexesOf(renamed)[1]?.where).toBe('placed_at IS NULL');

    const removed = removeColumns(table, [2]);
    // The first index keeps created_at; the second, on customer_id alone, goes
    expect(indexesOf(removed).map((index) => index.parts.map((part) => part.column))).toEqual([
      [3],
    ]);
  });

  it('makes a generated column lose its default and auto-increment, and plain again', () => {
    let table = updateColumn(orders(), 2, { default: '0', increment: 'identity' });
    table = updateColumn(table, 2, { generated: { expr: 'id * 2', stored: false } });

    expect(table.columns[1]).toMatchObject({ default: null, increment: null });
    expect(writeTable(table)).toContain('"default":null,"generated":{"expr":"id * 2"');

    const plain = updateColumn(table, 2, { generated: null });
    expect(plain.columns[1]).not.toHaveProperty('generated');
  });
});

describe('the index that serves a lookup', () => {
  it('takes an index led by the columns, the primary key, or a unique column', () => {
    let table = orders();
    expect(coveringIndex(table, [2])).toBeUndefined();
    expect(coveringIndex(table, [1])).toEqual({ kind: 'primary' });

    table = addIndex(table, [3, 2]).table;
    expect(coveringIndex(table, [2])).toBeUndefined();
    expect(coveringIndex(table, [2, 3])).toEqual({ kind: 'index', id: 5 });
    expect(coveringIndex(table, [3])).toEqual({ kind: 'index', id: 5 });

    // A partial index serves no lookup
    table = updateIndex(table, 5, { where: 'status = 1' });
    expect(coveringIndex(table, [3])).toBeUndefined();

    table = updateColumn(table, 4, { unique: true });
    expect(coveringIndex(table, [4])).toEqual({ kind: 'unique', column: 4 });
  });
});

describe('the block with its footer', () => {
  it('is as high as the server makes it, its footer folded to one line', () => {
    for (const { text, height } of sizes.tables) {
      const table = readTable(text);
      expect(table && tableSize(table, () => 0).height, text).toBe(height);
    }
  });

  it("shows GEN and IX among a row's flags", () => {
    const table = updateColumn(orders(), 2, { generated: { expr: 'id', stored: true } });
    const column = table.columns[1];
    expect(column && flagsOf(column, true)).toEqual(['GEN', 'IX']);
  });
});
