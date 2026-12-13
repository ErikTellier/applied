// A Database page's sequences, routines and table parts (docs/specs/database-routines.md): read
// and written back as the shared fixtures say, their blocks' heights as the server gives them, the
// footer, and the pure edits and cascades a rename or a delete makes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  addColumn,
  newTableDef,
  readTable,
  removeColumns,
  updateColumn,
  writeTable,
} from '../../src/diagrams/database-model.js';
import { FOOTER_HEIGHT, tableSize } from '../../src/diagrams/database-layout.js';
import {
  addPolicy,
  addTrigger,
  footerBadges,
  hashParts,
  newPartition,
  newSequenceDef,
  nextPart,
  nextvalOf,
  ownsColumn,
  readRoutine,
  readSequence,
  removeTrigger,
  renamedFunction,
  renamedOwner,
  renamedSequenceDefaults,
  routineSignature,
  setPartition,
  setRowSecurity,
  updateTrigger,
  writeRoutine,
  writeSequence,
} from '../../src/diagrams/database-routines.js';
import {
  routineRows,
  routineSize,
  sequenceRows,
  sequenceSize,
} from '../../src/diagrams/database-routines-layout.js';

interface Fixtures {
  sequences: { text: string; sequence: unknown; canonical: string }[];
  routines: { text: string; routine: unknown; canonical: string }[];
  tablesWithParts: {
    text: string;
    next: number;
    parts: Record<string, unknown>;
    canonical: string;
  }[];
}

interface Sizes {
  sequences: { text: string; height: number; contentWidth: number }[];
  routines: { text: string; height: number; contentWidth: number }[];
  tables: { text: string; height: number }[];
}

const read = (name: string): unknown =>
  JSON.parse(
    readFileSync(
      new URL(`../../../../packages/contracts/fixtures/${name}`, import.meta.url),
      'utf8',
    ),
  );
const fixtures = read('database-definitions.json') as Fixtures;
const sizes = read('database-sizes.json') as Sizes;

// Every character 7 wide, whatever the font
const measure = (text: string): number => text.length * 7;

describe('the sequences, routines and parts as the fixtures say', () => {
  it('reads and writes sequences and routines', () => {
    for (const { text, sequence, canonical } of fixtures.sequences) {
      const read = readSequence(text);
      expect(read, text).toEqual(sequence);
      expect(writeSequence(read ?? newSequenceDef(''))).toBe(canonical);
    }

    for (const { text, routine, canonical } of fixtures.routines) {
      const read = readRoutine(text);
      expect(read, text).toEqual(routine);
      expect(read && writeRoutine(read)).toBe(canonical);
    }

    expect(readSequence('not json')).toBeUndefined();
    expect(readRoutine('[1]')).toBeUndefined();
  });

  it("reads a table's parts, leaving bad ones out, and writes them only when not empty", () => {
    for (const { text, next, parts, canonical } of fixtures.tablesWithParts) {
      const table = readTable(text);
      expect(table?.next, text).toBe(next);
      const written = table && writeTable(table);
      expect(written).toBe(canonical);
      const back = JSON.parse(written ?? '{}') as Record<string, unknown>;

      for (const key of ['triggers', 'partition', 'rls', 'policies']) {
        expect(back[key], key).toEqual(parts[key]);
      }
    }
  });

  it('gives the heights the server gives', () => {
    for (const { text, height } of sizes.sequences) {
      const sequence = readSequence(text);
      expect(sequence && sequenceSize(sequence, measure).height).toBe(height);
    }

    for (const { text, height } of sizes.routines) {
      const routine = readRoutine(text);
      expect(routine && routineSize(routine, measure).height).toBe(height);
    }

    for (const { text, height } of sizes.tables) {
      const table = readTable(text);
      expect(table && tableSize(table, measure).height, text).toBe(height);
    }
  });
});

describe("a sequence's and a routine's rows", () => {
  it('shows start and increment always, the rest when set', () => {
    const sequence = { ...newSequenceDef('s'), start: null, cycle: true };
    expect(sequenceRows(sequence).map((row) => [row.label, row.value, row.muted])).toEqual([
      ['start', '1', true],
      ['increment', '1', false],
      ['cycle', 'yes', false],
    ]);
    expect(sequenceRows({ ...sequence, owner: { table: 'a', column: 'b' } }).at(-1)?.value).toBe(
      'a.b',
    );
  });

  it("shows a routine's arguments with their modes and a function's return", () => {
    const routine = readRoutine(fixtures.routines[0]?.text ?? '');
    expect(routine && routineRows(routine).map((row) => [row.label, row.pill])).toEqual([
      ['at', ''],
      ['n', 'OUT'],
      ['returns', ''],
    ]);
    expect(routine && routineSignature(routine)).toBe('touch(timestamptz)');
  });
});

describe("a table's parts", () => {
  const base = addColumn(newTableDef('events'), undefined, 'created_at', 'timestamptz').table;

  it('adds, changes and removes triggers and policies with ids from next', () => {
    const one = addTrigger(base, 'touch');
    expect(one.id).toBe(3);
    expect(one.table.next).toBe(4);
    expect(one.table.triggers?.[0]?.name).toBe('events_trigger_1');

    const of = updateTrigger(one.table, one.id, { of: [2] });
    expect(updateTrigger(of, one.id, { events: ['insert'] }).triggers?.[0]?.of).toEqual([]);
    expect(removeTrigger(one.table, one.id).triggers).toBeUndefined();

    const policy = addPolicy(one.table);
    expect(policy.id).toBe(4);
    expect(writeTable(base)).not.toContain('triggers');
  });

  it('takes removed columns out of the triggers and the key', () => {
    const one = addTrigger(base, 'touch');
    const table = setPartition(updateTrigger(one.table, one.id, { of: [2] }), {
      ...newPartition(one.table, 'range'),
      key: [2],
    });
    const pruned = removeColumns(table, [2]);
    expect(pruned.triggers?.[0]?.of).toEqual([]);
    expect(pruned.partition?.key).toEqual([]);
  });

  it('shows a footer only with parts, and grows the block by it', () => {
    expect(footerBadges(base)).toEqual([]);
    const secured = setRowSecurity(addPolicy(base).table, 'forced');
    const partitioned = setPartition(secured, {
      ...newPartition(secured, 'hash'),
      parts: hashParts(secured, 4),
    });
    expect(footerBadges(partitioned).map((badge) => [badge.icon, badge.label])).toEqual([
      ['layers', 'HASH created_at · 4'],
      ['shield-check', '1'],
    ]);
    expect(tableSize(partitioned, measure).height).toBe(
      tableSize(base, measure).height + FOOTER_HEIGHT,
    );
    expect(setRowSecurity(secured, null).rls).toBeUndefined();
  });

  it('makes the next partition from the last', () => {
    const range = setPartition(base, {
      ...newPartition(base, 'range'),
      parts: [{ name: 'events_p1', default: false, bounds: ['1', '2'] }],
    });
    expect(nextPart(range)).toEqual({ name: 'events_p2', default: false, bounds: ['2', ''] });
    const hash = setPartition(base, { ...newPartition(base, 'hash'), parts: hashParts(base, 2) });
    expect(nextPart(hash).bounds).toEqual(['2', '2']);
  });
});

describe('renames and deletes', () => {
  it("follows a function's rename in the triggers", () => {
    const table = addTrigger(newTableDef('t'), 'old').table;
    expect(renamedFunction(table, 'old', 'new').triggers?.[0]?.function).toBe('new');
    expect(renamedFunction(table, 'other', 'new')).toBe(table);
  });

  it("follows a sequence's rename in the defaults", () => {
    const table = updateColumn(newTableDef('t'), 1, {
      increment: null,
      default: "nextval('a_seq'::regclass)",
    });
    expect(nextvalOf(table.columns[0]?.default ?? null)).toBe('a_seq');
    expect(renamedSequenceDefaults(table, 'a_seq', 'b_seq').columns[0]?.default).toBe(
      "nextval('b_seq')",
    );
  });

  it("follows its owner's table and column renames, and goes with them", () => {
    const before = newTableDef('orders');
    const after = updateColumn({ ...before, name: 'purchases' }, 1, { name: 'number' });
    const sequence = { ...newSequenceDef('s'), owner: { table: 'orders', column: 'id' } };
    expect(renamedOwner(sequence, before, after).owner).toEqual({
      table: 'purchases',
      column: 'number',
    });
    expect(ownsColumn(sequence, 'orders')).toBe(true);
    expect(ownsColumn(sequence, 'orders', ['other'])).toBe(false);
  });
});
