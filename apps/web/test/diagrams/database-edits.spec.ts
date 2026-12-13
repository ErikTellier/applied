// The selection tabs of a Database page (docs/specs/diagram-pages.md, item 17): the tab a
// selection shows by its roles, the columns' flags read, a key as a change names it; every table
// arranged by its relations.
import { describe, expect, it } from 'vitest';
import type { BrickFields } from '@applied/contracts/change';
import {
  arrangedTables,
  columnFlagsOf,
  databaseTabOf,
  editId,
} from '../../src/diagrams/database-edits.js';
import { ROLE_COLUMN, ROLE_RELATION, ROLE_TABLE_NAME } from '../../src/diagrams/database.js';

interface Row {
  key: string;
  fields: BrickFields;
}

// A table's brick, for its box
const brick = (): BrickFields => ({
  x: 0,
  y: 0,
  width: 280,
  height: 94,
  fill: 2,
  color: 2,
  border: 0,
  dashed: false,
  text: '',
  textSize: 0,
  align: 0,
  shape: 0,
  handSized: true,
  points: '',
  order: 1,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  role: 1,
});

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

  it('names a saved brick by its id and a new one by its reference', () => {
    expect(editId('#42')).toBe(42);
    expect(editId('n3')).toBe('n3');
  });
});

describe('the Database arrangements', () => {
  it('arranges the tables in layers, a table before those that refer to it', () => {
    const table = (key: string, x: number, y: number): Row => ({
      key,
      fields: { ...brick(), x, y, width: 240, height: 94 },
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
