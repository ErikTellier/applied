// A table written on the empty board (src/database/written-table.ts; docs/specs/one-simple-app.md, item
// 10): the type each column's name says, the key, and the columns a table linked with Tab is joined on.
import type { TableDef } from '@applied/contracts/database';
import type { DatabaseDraft } from '../../src/database/draft.js';
import { joinWritten, writtenColumn, writtenTable } from '../../src/database/written-table.js';

describe('a column written', () => {
  it.each([
    ['id', 'bigint'],
    ['customer_id', 'bigint'],
    ['paid', 'text'],
    ['created_at', 'timestamptz'],
    ['due_on', 'date'],
    ['birth_date', 'date'],
    ['candidate', 'text'],
    ['price', 'numeric'],
    ['stock_count', 'integer'],
    ['is_open', 'boolean'],
    ['email', 'text'],
  ])('%s is a %s', (name, type) => {
    expect(writtenColumn(name)).toMatchObject({ name, type });
  });

  it('has the type written after it', () => {
    expect(writtenColumn('price numeric(10,2)')).toEqual({
      name: 'price',
      type: 'numeric',
      size: '10,2',
    });
    expect(writtenColumn('first name')).toEqual({ name: 'first name', type: 'text', size: '' });
  });
});

describe('a table written', () => {
  it('has the columns written alone, id its key', () => {
    const table = writtenTable('orders', ['id', 'email', ' ']);
    expect(table.columns.map(({ name, key, increment }) => [name, key, increment])).toEqual([
      ['id', true, true],
      ['email', false, false],
    ]);
    expect(table.next).toBeGreaterThan(2);
  });

  it('has the usual key when none is written, and a name of its own', () => {
    expect(writtenTable('orders', []).columns).toHaveLength(1);
    expect(writtenTable('orders', [], ['orders']).name).toBe('orders_2');
  });
});

describe('two tables joined', () => {
  const joined = (from: TableDef, to: TableDef): unknown[] => {
    const tables = new Map([
      ['1', from],
      ['2', to],
    ]);
    const ends: unknown[] = [];
    joinWritten(
      {
        table: (key: string) => tables.get(key),
        setTable: (key: string, table: TableDef) => tables.set(key, table),
        relate: (...given: unknown[]) => ends.push(...given),
      } as unknown as DatabaseDraft,
      '1',
      '2',
    );
    return ends;
  };

  it('goes through the column that names the other, whichever has it', () => {
    const customers = writtenTable('customers', ['id', 'email']);
    const orders = writtenTable('orders', ['id', 'customer_id']);
    expect(joined(customers, orders)).toEqual([{ table: '2', column: 2 }, { table: '1' }]);
    expect(joined(orders, customers)).toEqual([{ table: '1', column: 2 }, { table: '2' }]);
  });

  it('goes through a column of the same name, else gives the first table one', () => {
    const a = writtenTable('a', ['id', 'code']);
    const b = writtenTable('b', ['id', 'code']);
    expect(joined(a, b)).toEqual([
      { table: '1', column: 2 },
      { table: '2', column: 2 },
    ]);
    expect(joined(writtenTable('a', []), writtenTable('b', []))).toEqual([
      { table: '1', column: undefined },
      { table: '2' },
    ]);
  });
});
