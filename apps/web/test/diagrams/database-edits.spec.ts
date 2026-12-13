// The selection tabs' edits of a Database page (docs/specs/diagram-pages.md, item 17): the tab a
// selection shows by its roles, the columns' flags read and toggled, a row moved in its table.
import { describe, expect, it } from 'vitest';
import type { BrickFields } from '@applied/contracts/change';
import {
  columnFlagsOf,
  databaseTabOf,
  editId,
  flagEdits,
  movedRowEdit,
} from '../../src/diagrams/database-edits.js';
import {
  newTable,
  ROLE_COLUMN,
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
      null: false,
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
      [{ text: 'id uuid' }, { text: 'customer_id uuid' }],
    );
  });

  it('moves a row past its neighbour, never past the table end', () => {
    const table = rows();
    const up = movedRowEdit(table, '#12', -1);
    expect(up).toEqual({ op: 'update', id: 12, fields: { y: at(table, 1).fields.y - 15.5 } });
    expect(movedRowEdit(table, '#10', -1)).toBeUndefined();
    expect(movedRowEdit(table, '#12', 1)).toBeUndefined();
  });

  it('names a saved brick by its id and a new one by its reference', () => {
    expect(editId('#42')).toBe(42);
    expect(editId('n3')).toBe('n3');
  });
});
