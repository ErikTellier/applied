// The edits of a table and of an enum (src/database/table-edits.ts): each gives a new definition, the
// numbers of the columns never given twice.
import { readDefinition, writeDefinition, type TableDef } from '@applied/contracts/database';
import {
  addColumn,
  changeColumn,
  deleteColumn,
  freeName,
  moveColumn,
  newEnum,
  newTable,
  setIndex,
  setRule,
  setValues,
} from '../../src/database/table-edits.js';

const add = (table: TableDef, name: string): TableDef => addColumn(table, { name })?.table ?? table;
const INDEX = {
  name: '',
  unique: false,
  constraint: false,
  columns: [],
  descending: [],
  condition: '',
  purpose: '',
};
const names = (table: TableDef): string[] => table.columns.map((column) => column.name);

describe('table edits', () => {
  it('names what is made apart from what is there', () => {
    expect(freeName('orders', ['Orders '])).toBe('orders_2');
    expect(freeName('orders_2', ['orders', 'orders_2'])).toBe('orders_3');
    expect(freeName('orders', [])).toBe('orders');
    expect(Array.from(freeName('é'.repeat(200), ['é'.repeat(200)]))).toHaveLength(200);
    expect(newTable('orders', ['orders']).name).toBe('orders_2');
  });

  it('adds, moves and deletes columns, a number never given again', () => {
    const table = add(add(newTable('orders'), 'total'), 'total');
    expect(names(table)).toEqual(['id', 'total', 'total_2']);
    expect(names(moveColumn(table, 3, 0))).toEqual(['total_2', 'id', 'total']);
    expect(names(moveColumn(table, 1, 99))).toEqual(['total', 'total_2', 'id']);
    expect(moveColumn(table, 9, 0)).toBe(table);

    const less = deleteColumn(table, 3);
    expect(addColumn(less)?.column).toBe(4);
    expect(names(addColumn(less, {}, 1)?.table ?? less)).toEqual(['id', 'column', 'total']);
  });

  it('keeps a primary key from being empty', () => {
    const table = add(newTable('orders'), 'total');
    expect(changeColumn(table, 1, { empty: true }).columns[0]).toMatchObject({
      key: false,
      empty: true,
    });
    const empty = changeColumn(table, 2, { empty: true });
    expect(changeColumn(empty, 2, { key: true }).columns[1]).toMatchObject({
      key: true,
      empty: false,
    });
    expect(changeColumn(table, 9, { name: 'x' })).toBe(table);
  });

  it('holds the indexes to the columns there are', () => {
    const table = setIndex(add(newTable('orders'), 'total'), 0, {
      name: '',
      unique: false,
      constraint: false,
      columns: [2],
      descending: [],
      condition: 'total > 0',
      purpose: '',
    });
    expect(table.indexes).toHaveLength(1);
    expect(setIndex(table, 1, { ...INDEX, columns: [9] })).toBe(table);
    expect(setIndex(table, 0, null).indexes).toEqual([]);
    expect(deleteColumn(table, 2).indexes).toEqual([]);
    expect(readDefinition(writeDefinition(table))).toEqual(table);
  });

  it('keeps the descending columns of an index among its own, in their order', () => {
    const table = setIndex(add(add(newTable('orders'), 'total'), 'placed_on'), 0, {
      ...INDEX,
      columns: [3, 2],
      descending: [2, 1, 3],
    });
    expect(table.indexes[0]?.descending).toEqual([3, 2]);
    expect(deleteColumn(table, 3).indexes).toEqual([{ ...INDEX, columns: [2], descending: [2] }]);
    expect(readDefinition(writeDefinition(table))).toEqual(table);
  });

  it('sets, changes and deletes a rule, never one that says nothing', () => {
    const rule = { name: 'in_order', check: 'ends_at > starts_at', purpose: '' };
    const table = setRule(newTable('visits'), 0, rule);
    expect(setRule(table, 1, { ...rule, check: ' ' })).toBe(table);
    const two = setRule(table, 1, { ...rule, name: '' });
    expect(two.rules).toHaveLength(2);
    expect(readDefinition(writeDefinition(two))).toEqual(two);
    expect(setRule(two, 0, null).rules).toEqual([{ ...rule, name: '' }]);
  });

  it('keeps what a value means as the list is written again', () => {
    const list = setValues(newEnum('state'), ['new', ' paid ', '', 'new']);
    expect(list.values.map(({ name }) => name)).toEqual(['new', 'paid']);
    const told = { ...list, values: [{ name: 'new', purpose: 'Not seen yet' }] };
    expect(setValues(told, ['paid', 'new']).values[1]?.purpose).toBe('Not seen yet');
  });
});
