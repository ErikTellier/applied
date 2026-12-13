// The selection tabs' edits of a Database page (docs/specs/diagram-pages.md, item 17): the tab a
// selection shows by its roles, the columns' flags read and toggled, a row moved in its table;
// the keys put first, a table's fitted width, every table arranged by its relations.
import { describe, expect, it } from 'vitest';
import type { BrickFields } from '@applied/contracts/change';
import {
  arrangedTables,
  columnFlagsOf,
  columnFlagsShown,
  databaseTabOf,
  editId,
  fittedWidth,
  flagEdits,
  keysFirstEdits,
  movedRowEdit,
  rowWidth,
} from '../../src/diagrams/database-edits.js';
import {
  newTable,
  ROLE_COLUMN,
  ROLE_ENUM_VALUE,
  ROLE_RELATION,
  ROLE_TABLE_NAME,
} from '../../src/diagrams/database.js';

interface Row {
  key: string;
  fields: BrickFields;
}

// A row by its index, which the table has
const at = (table: Row[], i: number): Row => {
  const row = table[i];

  if (!row) {
    throw new Error(`no row ${String(i)}`);
  }

  return row;
};

const rows = (): Row[] =>
  newTable(0, 0, 'orders', ['id uuid pk', 'customer_id uuid', 'total numeric']).rows.map(
    (fields, i) => ({ key: `#${String(10 + i)}`, fields }),
  );

describe('the Database tabs', () => {
  it('shows a tab for one role, none for mixed roles or annotations', () => {
    expect(databaseTabOf([ROLE_TABLE_NAME])).toBe('Table');
    expect(databaseTabOf([ROLE_COLUMN, ROLE_COLUMN])).toBe('Column');
    expect(databaseTabOf([ROLE_RELATION])).toBe('Relation');
    expect(databaseTabOf([ROLE_COLUMN, ROLE_TABLE_NAME])).toBeUndefined();
    expect(databaseTabOf([0])).toBeUndefined();
  });

  it('reads the columns flags, mixed where they differ', () => {
    expect(columnFlagsOf(['id uuid pk', 'email text unique'])).toEqual({
      pk: 'mixed',
      unique: 'mixed',
      // A key is never null; another column may be unless it says not null
      notNull: 'mixed',
      increment: false,
    });
  });

  it('sets a flag on every column when one lacks it, then clears it', () => {
    const table = rows();
    const id = at(table, 0);
    const customer = at(table, 1);
    const set = flagEdits([id, customer], 'pk');
    expect(set).toEqual([{ op: 'update', id: 11, fields: { text: 'customer_id uuid pk' } }]);

    const keyed = { ...customer, fields: { ...customer.fields, text: 'customer_id uuid pk' } };
    expect(flagEdits([id, keyed], 'pk').map((edit) => edit.op === 'update' && edit.fields)).toEqual(
      // A column that was a key stays not null
      [{ text: 'id uuid not null' }, { text: 'customer_id uuid not null' }],
    );
  });

  it('moves a row past its neighbour, never past the table end', () => {
    const table = rows();
    const up = movedRowEdit(table, '#12', -1);
    expect(up).toEqual({ op: 'update', id: 12, fields: { y: at(table, 1).fields.y - 18.5 } });
    expect(movedRowEdit(table, '#10', -1)).toBeUndefined();
    expect(movedRowEdit(table, '#12', 1)).toBeUndefined();
  });

  it('names a saved brick by its id and a new one by its reference', () => {
    expect(editId('#42')).toBe(42);
    expect(editId('n3')).toBe('n3');
  });
});

describe('the Database arrangements', () => {
  it('puts the keys first under the header, the others in their order', () => {
    const table = newTable(0, 0, 'lines', [
      'note text',
      'order_id uuid pk',
      'qty int',
      'product_id uuid pk',
    ]).rows.map((fields, i) => ({ key: `#${String(20 + i)}`, fields }));
    const slot = (i: number): number => at(table, i).fields.y;

    // note (20), order_id (21), qty (22), product_id (23): the two keys first
    expect(keysFirstEdits(table)).toEqual([
      { op: 'update', id: 21, fields: { y: slot(0) } },
      { op: 'update', id: 23, fields: { y: slot(1) } },
      { op: 'update', id: 20, fields: { y: slot(2) } },
      { op: 'update', id: 22, fields: { y: slot(3) } },
    ]);
    // Already first: nothing to move
    expect(keysFirstEdits(rows())).toEqual([]);
  });

  it('fits a table to its widest row, 280 at least, on the grid of 8', () => {
    expect(fittedWidth([90, 120])).toBe(280);
    expect(fittedWidth([90, 281.5])).toBe(288);
    expect(fittedWidth([])).toBe(280);
    // An enum's least is its own
    expect(fittedWidth([90], 200)).toBe(200);
  });

  it('makes a table at the block size, its rows in its colour', () => {
    const { frame, header, rows: made } = newTable(0, 0, 'orders', ['id uuid pk', 'n int'], 4);
    expect([frame.width, frame.height]).toEqual([280, 8 + 46 + 2 * 36 + 8]);
    expect([header.x, header.y, header.width, header.height]).toEqual([8, 8, 264, 46]);
    expect(made.map((row) => [row.y, row.height, row.color])).toEqual([
      [54, 36, 4],
      [90, 36, 4],
    ]);
  });

  it('measures a row as the table block lays it out', () => {
    // Every character 0.5 wide at a size of 1, a bold one 0.6
    const measure = (text: string, face = 0): number => text.length * (face === 0 ? 0.5 : 0.6);
    // Borders 2, body 16, row padding 20, badge 22, then name, 10, type
    const body = 2 + 16 + 20;
    expect(rowWidth('email text', ROLE_COLUMN, measure)).toBe(
      body + 22 + 10 + 5 * 0.5 * 13 + 10 + 4 * 0.5 * 12.5,
    );
    // Two pills, NN and CK, each its text and 10, 4 apart, then 10 before the type
    const pill = 2 * 0.6 * 10.5 + 10;
    expect(rowWidth('qty int not null check (qty>0)', ROLE_COLUMN, measure)).toBe(
      body + 22 + 10 + 3 * 0.5 * 13 + 10 + (pill + 4 + pill) + 10 + 3 * 0.5 * 12.5,
    );
    // A header: its icon and its name, bold
    expect(rowWidth('**orders**', ROLE_TABLE_NAME, measure)).toBe(
      2 + 16 + 16 + 10 + 6 * 0.6 * 14 + 14,
    );
    expect(rowWidth('shipped', ROLE_ENUM_VALUE, measure)).toBe(body + 7 * 0.5 * 13);
  });

  it("shows a column's pills: AI, NN for a column not a key, CK", () => {
    expect(columnFlagsShown('id int pk increment')).toEqual(['AI']);
    expect(columnFlagsShown('qty int not null check (qty>0)')).toEqual(['NN', 'CK']);
    expect(columnFlagsShown('note text')).toEqual([]);
  });

  it('arranges the tables in layers, a table before those that refer to it', () => {
    const table = (key: string, x: number, y: number): Row => ({
      key,
      fields: { ...at(rows(), 0).fields, x, y, width: 240, height: 94 },
    });
    // orders refers to customers; lines refers to orders: three layers, left to right
    const tables = [table('lines', 0, 0), table('orders', 500, 400), table('customers', 900, 0)];
    const placed = arrangedTables(tables, [
      { from: 2, to: 1 },
      { from: 1, to: 0 },
    ]);
    const x = (key: string): number => placed.get(key)?.x ?? Number.NaN;

    expect(x('customers')).toBeLessThan(x('orders'));
    expect(x('orders')).toBeLessThan(x('lines'));
    // The whole kept at the tables' top left corner
    expect(Math.min(...[...placed.values()].map((corner) => corner.x))).toBe(0);
    expect(arrangedTables([], []).size).toBe(0);
  });
});
