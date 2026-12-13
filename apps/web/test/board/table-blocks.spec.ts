// The geometry of a Database page's blocks, drawn from their definitions
// (docs/specs/database-editor.md, Front: Drawing; their look is docs/specs/database-tables.md's):
// a row's badge, flags, name and type, a header's parts, the rows' places from database-layout.ts,
// the timestamps, the cache, the roles drawn as blocks, the tints.
import { describe, expect, it } from 'vitest';
import {
  BLOCK_HEADER,
  rowTop,
  tableSize,
  VALUE_HEIGHT,
  type BlockTextMeasure,
} from '../../src/diagrams/database-layout.js';
import {
  blankColumn,
  newTableDef,
  writeEnum,
  writeTable,
  type ColumnDef,
} from '../../src/diagrams/database-model.js';
import {
  BADGE_KEY,
  BADGE_NONE,
  BADGE_UNIQUE,
  BLOCK_ENUM,
  BLOCK_TABLE,
  blockLayout,
  columnParts,
  headerParts,
  isBlockRole,
  isCardRole,
  isEnumType,
  isTimestamp,
  tint,
  valueParts,
} from '../../src/board/table-blocks.js';

// Every character half a unit wide at a size of 1, at the font's size
const SIZES = { header: 14, name: 13, type: 12.5, flag: 10.5 };
const measure: BlockTextMeasure = (text, font) => Array.from(text).length * 0.5 * SIZES[font];

// A column with some modifiers
const column = (name: string, type: string, more: Partial<ColumnDef> = {}): ColumnDef => ({
  ...blankColumn(1, name, type),
  ...more,
});

describe('columnParts', () => {
  it('gives the badge of the definition, the name after its column, the type at the right', () => {
    const key = columnParts(column('id', 'uuid', { pk: true, notNull: true }), 262, measure);
    expect(key.badge).toBe(BADGE_KEY);
    expect(key.nameX).toBe(42);
    expect(key.typeX + key.typeWidth).toBe(252);

    expect(columnParts(column('email', 'text', { unique: true }), 262, measure).badge).toBe(
      BADGE_UNIQUE,
    );
    expect(columnParts(column('email', 'text'), 262, measure).badge).toBe(BADGE_NONE);
  });

  it('lays the pills before the type, 4 apart, in their order', () => {
    const parts = columnParts(
      column('n', 'int', { notNull: true, increment: 'identity' }),
      262,
      measure,
    );
    const [ai, nn] = parts.pills;
    expect(parts.pills.map((pill) => pill.label)).toEqual(['AI', 'NN']);
    expect((ai?.x ?? 0) + (ai?.width ?? 0) + 4).toBeCloseTo(nn?.x ?? 0);
    expect((nn?.x ?? 0) + (nn?.width ?? 0) + 10).toBeCloseTo(parts.typeX);
  });

  it("knows an enum's name from a type, and a timestamp", () => {
    expect(columnParts(column('state', 'order_state'), 262, measure).enumType).toBe(true);
    expect(columnParts(column('n', 'varchar(80)'), 262, measure).enumType).toBe(false);
    expect(isEnumType('text[]')).toBe(false);
    expect(isEnumType('')).toBe(false);
    expect(columnParts(column('created_at', 'timestamptz'), 262, measure).timestamp).toBe(true);
    expect(isTimestamp('updated_at')).toBe(true);
    expect(isTimestamp('created')).toBe(false);
  });

  it('cuts a long name so it ends before the pills', () => {
    const parts = columnParts(column('n'.repeat(80), 'int', { notNull: true }), 262, measure);
    expect(parts.name.endsWith('…')).toBe(true);
    expect(parts.nameX + parts.nameWidth).toBeLessThanOrEqual((parts.pills[0]?.x ?? 0) - 10);
  });

  it('fits whole in the width tableSize gives its table', () => {
    const def = {
      ...newTableDef('t', 'generic'),
      columns: [column('a_rather_long_name', 'varchar(255)', { notNull: true, unique: true })],
    };
    const { width } = tableSize(def, measure);
    const layout = blockLayout(BLOCK_TABLE, writeTable(def), width, measure);
    const parts = layout?.rows[0]?.parts;
    expect(parts?.name).toBe('a_rather_long_name');
    expect(parts?.type).toBe('varchar(255)');
  });
});

describe('valueParts', () => {
  it("draws an enum's value with no badge and no type", () => {
    const value = valueParts('shipped', 170, measure);
    expect(value.badge).toBe(BADGE_NONE);
    expect(value.type).toBe('');
    expect(value.nameX).toBe(10);
  });
});

describe('headerParts', () => {
  it('places the icon 16 in from the border and the name after it', () => {
    const parts = headerParts('orders', 280, measure);
    expect(parts.iconX).toBe(17);
    expect(parts.nameX).toBe(43);
    expect(parts.name).toBe('orders');
  });
});

describe('blockLayout', () => {
  const def = {
    ...newTableDef('orders', 'postgresql'),
    icon: 'cart',
    columns: [
      column('id', 'uuid', { pk: true, notNull: true }),
      { ...column('total', 'numeric'), id: 2 },
      { ...column('created_at', 'timestamptz'), id: 3 },
      { ...column('updated_at', 'timestamptz'), id: 4 },
    ],
    next: 5,
  };
  const text = writeTable(def);

  it("places a table's rows by rowTop, inside the body's padding, its timestamps last", () => {
    const layout = blockLayout(BLOCK_TABLE, text, 280, measure);
    expect(layout?.icon).toBe('cart');
    expect(layout?.rowX).toBe(9);
    expect(layout?.rowWidth).toBe(262);
    expect(layout?.rows.map((row) => [row.id, row.top])).toEqual([
      [1, rowTop(0)],
      [2, rowTop(1)],
      [3, rowTop(2)],
      [4, rowTop(3)],
    ]);
    expect(layout?.stamps).toBe(2);
  });

  it('gives the table icon by default, and the list to an enum', () => {
    expect(
      blockLayout(BLOCK_TABLE, writeTable(newTableDef('t', 'generic')), 280, measure)?.icon,
    ).toBe('table');
    const enumeration = blockLayout(
      BLOCK_ENUM,
      writeEnum({
        name: 'state',
        values: [
          { name: 'new', note: null },
          { name: 'paid', note: null },
        ],
      }),
      280,
      measure,
    );
    expect(enumeration?.icon).toBe('list');
    expect(enumeration?.rows.map((row) => [row.id, row.top])).toEqual([
      [1, rowTop(0, VALUE_HEIGHT)],
      [2, rowTop(1, VALUE_HEIGHT)],
    ]);
    expect(rowTop(0)).toBeGreaterThan(BLOCK_HEADER);
  });

  it('is kept by text and width, and none for a text that is not a definition', () => {
    expect(blockLayout(BLOCK_TABLE, text, 280, measure)).toBe(
      blockLayout(BLOCK_TABLE, text, 280, measure),
    );
    expect(blockLayout(BLOCK_TABLE, text, 296, measure)).not.toBe(
      blockLayout(BLOCK_TABLE, text, 280, measure),
    );
    expect(blockLayout(BLOCK_TABLE, 'orders', 280, measure)).toBeUndefined();
    expect(blockLayout(BLOCK_TABLE, 'orders', 280, measure)).toBeUndefined();
  });
});

describe('the blocks', () => {
  it('are the roles of a table, a group and an enum; the rows are no longer bricks', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(isBlockRole)).toEqual([
      false,
      true,
      false,
      false,
      false,
      true,
      true,
      false,
    ]);
    expect([1, 5, 6].map(isCardRole)).toEqual([true, false, true]);
  });

  it('tint a colour with white', () => {
    expect(tint(0x000000, 0)).toBe(0xffffff);
    expect(tint(0x3366d6, 1)).toBe(0x3366d6);
    expect(tint(0x000000, 0.5)).toBe(0x808080);
  });
});
