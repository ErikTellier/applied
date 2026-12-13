// The geometry of a Database page's blocks (docs/specs/database-tables.md, items 1 to 4 and 6):
// a row's badge, flags, name and type, a header's parts, the tints.
import { describe, expect, it } from 'vitest';
import {
  BADGE_KEY,
  BADGE_NONE,
  BADGE_UNIQUE,
  columnNaturalWidth,
  columnParts,
  flagsOf,
  headerParts,
  isBlockRole,
  isTimestamp,
  tint,
} from '../../src/board/table-blocks.js';

// Every character half a unit wide at a size of 1
const measure = (text: string): number => Array.from(text).length * 0.5;

describe('flagsOf', () => {
  it('says AI, NN and CK in that order, no NN for a key', () => {
    expect(flagsOf('id int pk increment')).toEqual(['AI']);
    expect(flagsOf('total int not null check (total > 0) increment')).toEqual(['AI', 'NN', 'CK']);
    expect(flagsOf('note text')).toEqual([]);
  });
});

describe('columnParts', () => {
  it('gives the badge of the line, the name after its column, the type at the right', () => {
    const key = columnParts('id uuid pk', 280, measure);
    expect(key.badge).toBe(BADGE_KEY);
    expect(key.nameX).toBe(42);
    expect(key.typeX + key.typeWidth).toBe(270);

    expect(columnParts('email text unique', 280, measure).badge).toBe(BADGE_UNIQUE);
    expect(columnParts('email text', 280, measure).badge).toBe(BADGE_NONE);
  });

  it('lays the pills before the type, 4 apart, in their order', () => {
    const parts = columnParts('n int not null increment', 280, measure);
    const [ai, nn] = parts.pills;
    expect(parts.pills.map((pill) => pill.label)).toEqual(['AI', 'NN']);
    expect((ai?.x ?? 0) + (ai?.width ?? 0) + 4).toBeCloseTo(nn?.x ?? 0);
    expect((nn?.x ?? 0) + (nn?.width ?? 0) + 10).toBeCloseTo(parts.typeX);
  });

  it("knows an enum's name from a type, and a timestamp", () => {
    expect(columnParts('state order_state', 280, measure).enumType).toBe(true);
    expect(columnParts('n varchar(80)', 280, measure).enumType).toBe(false);
    expect(columnParts('created_at timestamptz', 280, measure).timestamp).toBe(true);
    expect(isTimestamp('updated_at')).toBe(true);
    expect(isTimestamp('created')).toBe(false);
  });

  it("draws an enum's value with no badge and no type", () => {
    const value = columnParts('shipped', 170, measure, true);
    expect(value.badge).toBe(BADGE_NONE);
    expect(value.type).toBe('');
    expect(value.nameX).toBe(10);
  });

  it('cuts a long name so it ends before the pills', () => {
    const parts = columnParts(`${'n'.repeat(80)} int not null`, 280, measure);
    expect(parts.name.endsWith('…')).toBe(true);
    expect(parts.nameX + parts.nameWidth).toBeLessThanOrEqual((parts.pills[0]?.x ?? 0) - 10);
  });
});

describe('columnNaturalWidth', () => {
  it('holds every part whole', () => {
    const line = 'email text unique not null';
    const width = columnNaturalWidth(line, measure);
    const parts = columnParts(line, width, measure);
    expect(parts.name).toBe('email');
    expect(parts.type).toBe('text');
  });
});

describe('headerParts', () => {
  it('places the icon 16 in and the name after it', () => {
    const parts = headerParts('orders', 280, measure);
    expect(parts.iconX).toBe(16);
    expect(parts.nameX).toBe(42);
    expect(parts.name).toBe('orders');
  });
});

describe('the blocks', () => {
  it('are the roles of a table, its rows, a group and an enum, not a relation', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 7].map(isBlockRole)).toEqual([
      false,
      true,
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
  });

  it('tint a colour with white', () => {
    expect(tint(0x000000, 0)).toBe(0xffffff);
    expect(tint(0x3366d6, 1)).toBe(0x3366d6);
    expect(tint(0x000000, 0.5)).toBe(0x808080);
  });
});
