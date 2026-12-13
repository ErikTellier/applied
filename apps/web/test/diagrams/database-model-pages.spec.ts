// One database model on several pages (docs/specs/database-model-pages.md): an object's key read
// and stripped, what a view lacks, the tables one relation away, the hints of relations whose
// other table is elsewhere, and the copies placed among themselves.
import { describe, expect, it } from 'vitest';
import type { Model, ModelObject } from '../../src/api/models.js';
import {
  copyOn,
  hintsOf,
  isView,
  keyOfText,
  missingObjects,
  pagesOf,
  placedCopies,
  relatedKeys,
  withoutKey,
} from '../../src/diagrams/database-model-pages.js';
import { newTableDef, writeRelation, writeTable } from '../../src/diagrams/database-model.js';

// A table of the model, on the pages given, its brick's id there `page * 100 + key`
const table = (key: number, name: string, pages: number[]): ModelObject => ({
  key,
  role: 1,
  name,
  color: 0,
  width: 280,
  height: 120,
  text: writeTable({ ...newTableDef(name), key }),
  copies: pages.map((page) => ({ page, id: page * 100 + key })),
});

// A relation from a table's column 1 to another's column 1
const relation = (key: number, from: number, to: number, pages: number[]) => ({
  key,
  from,
  to,
  text: writeRelation({
    key,
    from: 1,
    to: 1,
    onDelete: 'no action',
    onUpdate: 'no action',
    name: null,
  }),
  startHead: 0,
  endHead: 0,
  copies: pages.map((page) => ({ page, id: page * 1000 + key })),
});

// Shop (1) holds every table; Billing (2) orders and payments
const model: Model = {
  id: 1,
  pages: [
    { id: 1, title: 'Shop', region: 0 },
    { id: 2, title: 'Billing', region: 5 },
  ],
  objects: [
    table(10, 'orders', [1, 2]),
    table(11, 'customers', [1]),
    table(12, 'payments', [1, 2]),
    table(13, 'invoices', [1]),
  ],
  relations: [
    relation(20, 10, 11, [1]), // orders → customers
    relation(21, 12, 10, [1, 2]), // payments → orders
    relation(22, 13, 10, [1]), // invoices → orders
    relation(23, 12, 13, [1]), // payments → invoices
  ],
};

describe('model keys', () => {
  it('reads a key written right after the version, and none elsewhere', () => {
    const text = writeTable({ ...newTableDef('orders'), key: 42 });

    expect(text.startsWith('{"v":1,"key":42,')).toBe(true);
    expect(keyOfText(text)).toBe(42);
    expect(keyOfText(writeTable(newTableDef('orders')))).toBeUndefined();
    expect(keyOfText('a note')).toBeUndefined();
  });

  it('strips a key and keeps whatever else the definition holds', () => {
    const text = '{"v":1,"key":7,"name":"t","columns":[],"later":{"key":3}}';

    expect(withoutKey(text)).toBe('{"v":1,"name":"t","columns":[],"later":{"key":3}}');
    expect(withoutKey('{"v":1,"name":"t"}')).toBe('{"v":1,"name":"t"}');
  });
});

describe('a model read', () => {
  it('tells a view from its main page', () => {
    expect(isView(model, 2)).toBe(true);
    expect(isView(model, 1)).toBe(false);
    expect(isView(undefined, 2)).toBe(false);
    expect(isView(model, 9)).toBe(false);
  });

  it('finds the copies and the pages of an object', () => {
    expect(copyOn(model, 10, 2)).toBe(210);
    expect(copyOn(model, 11, 2)).toBeUndefined();
    expect(copyOn(model, 21, 2)).toBe(2021);
    expect(pagesOf(model, 12).map((page) => page.title)).toEqual(['Shop', 'Billing']);
    expect(pagesOf(model, 11).map((page) => page.title)).toEqual(['Shop']);
  });

  it('lists what a view lacks by name, nothing on the main page', () => {
    expect(missingObjects(model, 2).map((object) => object.name)).toEqual([
      'customers',
      'invoices',
    ]);
    expect(missingObjects(model, 1)).toEqual([]);
  });

  it('finds the tables one relation away, both ways', () => {
    expect(relatedKeys(model, [12])).toEqual([10, 13]);
    expect(relatedKeys(model, [10, 12])).toEqual([11, 13]);
  });
});

describe('the hints', () => {
  it('points at the tables elsewhere from the column of the table present', () => {
    const hints = hintsOf(model, 2);

    expect(hints).toEqual(
      expect.arrayContaining([
        // orders → customers, on orders' column
        { brick: 210, column: 1, outgoing: true, others: [11], label: '→ customers' },
        // invoices → orders: on orders, the referenced side
        { brick: 210, column: 1, outgoing: false, others: [13], label: '← invoices' },
        // payments → invoices
        { brick: 212, column: 1, outgoing: true, others: [13], label: '→ invoices' },
      ]),
    );
    expect(hints).toHaveLength(3);
    expect(hintsOf(model, 1)).toEqual([]);
  });

  it('counts the referring tables when several are elsewhere', () => {
    const more: Model = {
      ...model,
      objects: [...model.objects, table(14, 'refunds', [1])],
      relations: [...model.relations, relation(24, 14, 10, [1])],
    };
    const hint = hintsOf(more, 2).find((one) => !one.outgoing);

    expect(hint?.label).toBe('← 2');
    expect(hint?.others).toEqual([13, 14]);
  });
});

describe('the copies placed', () => {
  it('centres the whole on the point, a table before those that refer to it', () => {
    const placed = placedCopies(model, [11, 10], { x: 1000, y: 500 });
    const customers = placed.get(11);
    const orders = placed.get(10);

    expect(customers && orders).toBeTruthy();
    // customers is referred to by orders: it comes first, to the left
    expect(customers?.x).toBeLessThan(orders?.x ?? 0);
    // The whole is centred on the point
    const right = Math.max(...[...placed.values()].map((corner) => corner.x + 280));
    const left = Math.min(...[...placed.values()].map((corner) => corner.x));
    expect(Math.abs((left + right) / 2 - 1000)).toBeLessThanOrEqual(1);
  });
});
