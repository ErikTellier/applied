// A Database page's relations as the arrows' store draws them (docs/specs/database-tables.md,
// items 9 and 10, and database-relations-plus.md): their ends drawn as crow's feet, the key's
// minimum from the foreign key's not null; grey and thin in Ink, in their colour otherwise, in
// the accent when hovered; a composite end's bracket; a self relation's C; their ends on the
// sides of their rows that face each other whatever was saved; and their inner segments in lanes.
import {
  HEAD_ARROW,
  HEAD_DOT,
  HEAD_MANY,
  HEAD_ONE,
  HEAD_ONE_OR_MANY,
  HEAD_ZERO_OR_MANY,
  HEAD_ZERO_OR_ONE,
  SIDE_E,
  SIDE_W,
} from '@applied/contracts/arrow';
import { LANE_GAP, Lanes } from '../../src/board/arrow-lanes.js';
import {
  ARROW_INSTANCE_FLOATS,
  ArrowStore,
  KIND_HEAD,
  type BrickBox,
  type PageArrow,
} from '../../src/board/arrows.js';
import { ROLE_RELATION } from '../../src/diagrams/database.js';
import { blankColumn, writeRelation, type TableDef } from '../../src/diagrams/database-model.js';
import { SELF_LOOP } from '../../src/diagrams/relation-ends.js';

// A relation from row #1 (the foreign key, many) to row #2 (the key, one), saved from #1's right
// side to #2's left
const relation = (startHead = HEAD_ONE_OR_MANY, endHead = HEAD_ONE): PageArrow => ({
  locked: false,
  role: ROLE_RELATION,
  start: { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: '#2', side: SIDE_W, at: 0.5, x: 0, y: 0 },
  width: 1,
  dashed: false,
  startHead,
  endHead,
  route: 0,
  bends: [],
  text: writeRelation({ from: 1, to: 1, onDelete: null, onUpdate: null, name: null }),
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
});

// An arrow's instances: each head's kind (its phase), and the flags of its first instance
const heads = (store: ArrowStore, key: string): number[] => {
  const entry = store.get(key);
  const found: number[] = [];

  for (let i = 0; i < (entry?.capacity ?? 0); i += 1) {
    const at = ((entry?.first ?? 0) + i) * ARROW_INSTANCE_FLOATS;

    if (store.instances[at + 8] === KIND_HEAD) {
      found.push(store.instances[at + 6] ?? -1);
    }
  }

  return found;
};
const flagsOf = (store: ArrowStore, key: string): number =>
  store.instances[(store.get(key)?.first ?? 0) * ARROW_INSTANCE_FLOATS + 9] ?? 0;
const widthOf = (store: ArrowStore, key: string): number =>
  store.instances[(store.get(key)?.first ?? 0) * ARROW_INSTANCE_FLOATS + 7] ?? 0;

describe('ArrowStore on a Database page', () => {
  const boxes = new Map<string, BrickBox>();
  const live = (brick: number | string) =>
    boxes.get(typeof brick === 'number' ? `#${String(brick)}` : brick);
  let nullable = false;
  // Every table: its columns 1 to 3, the first not null unless `nullable`
  const table = (): TableDef => ({
    name: 't',
    icon: null,
    note: null,
    next: 4,
    columns: [1, 2, 3].map((id) => ({ ...blankColumn(id, `c${String(id)}`), notNull: !nullable })),
  });
  const isNull = { nullable: () => nullable, table };

  beforeEach(() => {
    nullable = false;
    boxes.clear();
    boxes.set('#1', { x: 0, y: 0, width: 240, height: 30 });
    boxes.set('#2', { x: 400, y: 200, width: 240, height: 30 });
  });

  it("draws the ends as crow's feet, the line grey and 1.5 thick", () => {
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(), 1);
    store.update();

    expect(heads(store, 'a#1')).toEqual([HEAD_ONE_OR_MANY, HEAD_ONE]);
    expect(flagsOf(store, 'a#1') & 32).toBe(32);
    expect(widthOf(store, 'a#1')).toBe(1.5);
  });

  it('draws the key end 0..1 when the foreign key may be null, whatever was stored', () => {
    nullable = true;
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(HEAD_MANY, HEAD_ONE), 1);
    store.update();

    expect(heads(store, 'a#1')).toEqual([HEAD_ZERO_OR_MANY, HEAD_ZERO_OR_ONE]);
  });

  it('draws a relation in its colour, Ink grey', () => {
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, { ...relation(), color: 5 }, 1);
    store.update();

    expect(flagsOf(store, 'a#1') & 32).toBe(0);
    expect((flagsOf(store, 'a#1') >> 2) & 7).toBe(5);
  });

  it("draws a composite end's bracket: a dot on each of its rows", () => {
    boxes.set('#1', { x: 0, y: 0, width: 240, height: 200 });
    boxes.set('#2', { x: 400, y: 200, width: 240, height: 200 });
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    const text = writeRelation({
      from: 1,
      to: 1,
      more: [[3, 2]],
      onDelete: null,
      onUpdate: null,
      name: null,
    });
    store.put('a#1', 1, { ...relation(), text }, 1);
    store.update();

    expect(heads(store, 'a#1').filter((head) => head === HEAD_DOT)).toHaveLength(4);
  });

  it('draws a self relation as a C SELF_LOOP out of its side', () => {
    boxes.set('#1', { x: 0, y: 0, width: 240, height: 200 });
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put(
      'a#1',
      1,
      {
        ...relation(),
        start: { ...relation().start, at: 0.4 },
        end: { brick: '#1', side: SIDE_E, at: 0.6, x: 0, y: 0 },
      },
      1,
    );
    store.update();
    const route = [...(store.get('a#1')?.route.subarray(0, 8) ?? [])];

    expect(store.get('a#1')?.count).toBe(4);
    expect(route).toEqual([240, 80, 240 + SELF_LOOP, 80, 240 + SELF_LOOP, 120, 240, 120]);
  });

  it('draws the stored heads on any other page, and again once it leaves the Database page', () => {
    const store = new ArrowStore(live);
    store.put('a#1', 1, relation(HEAD_ONE_OR_MANY, HEAD_ARROW), 1);
    store.update();
    expect(heads(store, 'a#1')).toEqual([HEAD_ONE_OR_MANY, HEAD_ARROW]);
    expect(flagsOf(store, 'a#1') & 32).toBe(0);

    store.setDatabase(isNull);
    store.update();
    expect(heads(store, 'a#1')).toEqual([HEAD_ONE_OR_MANY, HEAD_ONE]);

    store.setDatabase(undefined);
    store.update();
    expect(heads(store, 'a#1')).toEqual([HEAD_ONE_OR_MANY, HEAD_ARROW]);
  });

  it('leaves each row from the side facing the other, whatever side was saved', () => {
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(), 1);
    store.update();
    expect([...(store.get('a#1')?.route.subarray(0, 2) ?? [])]).toEqual([240, 15]);

    // The foreign key's table moved past the other: its end goes to its left side, the key's to
    // its right
    boxes.set('#1', { x: 900, y: 0, width: 240, height: 30 });
    store.touchBrick('#1');
    store.update();
    const entry = store.get('a#1');
    const last = ((entry?.count ?? 0) - 1) * 2;
    expect([...(entry?.route.subarray(0, 2) ?? [])]).toEqual([900, 15]);
    expect([...(entry?.route.subarray(last, last + 2) ?? [])]).toEqual([640, 215]);
  });

  it("keeps each end at its saved place along its side: its column's row", () => {
    boxes.set('#1', { x: 0, y: 0, width: 240, height: 200 });
    boxes.set('#2', { x: 400, y: 200, width: 240, height: 100 });
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    const arrow = relation();
    store.put(
      'a#1',
      1,
      { ...arrow, start: { ...arrow.start, at: 0.25 }, end: { ...arrow.end, at: 0.75 } },
      1,
    );
    store.update();
    const entry = store.get('a#1');
    const last = ((entry?.count ?? 0) - 1) * 2;

    expect([...(entry?.route.subarray(0, 2) ?? [])]).toEqual([240, 50]);
    expect([...(entry?.route.subarray(last, last + 2) ?? [])]).toEqual([400, 275]);
  });

  it('never draws its text, its definition, as a label', () => {
    const store = new ArrowStore(live);
    store.setMeasure(() => 8);
    store.put('a#1', 1, { ...relation(), text: '{"v":1,"from":2,"to":1}' }, 1);
    store.update();
    expect(store.labelOf('a#1')).toBeDefined();

    store.setDatabase(isNull);
    store.update();
    expect(store.labelOf('a#1')).toBeUndefined();
  });

  it('leaves both rows on the same side when their tables overlap across', () => {
    boxes.set('#2', { x: 20, y: 200, width: 300, height: 30 });
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(), 1);
    store.update();
    const entry = store.get('a#1');
    const last = ((entry?.count ?? 0) - 1) * 2;

    // The left edges are closer than the right ones: both leave on the left
    expect(entry?.route[0]).toBe(0);
    expect(entry?.route[last]).toBe(20);
  });

  it('draws a relation hovered in the accent, not another arrow', () => {
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(), 1);
    store.put('a#2', 2, { ...relation(), role: 0 }, 1);
    store.update();

    store.hover('a#1');
    store.update();
    expect(flagsOf(store, 'a#1') & 2).toBe(2);

    store.hover('a#2');
    store.update();
    expect(flagsOf(store, 'a#1') & 2).toBe(0);
    expect(flagsOf(store, 'a#2') & 2).toBe(0);
  });

  it('puts two relations from one table to another in lanes LANE_GAP apart', () => {
    boxes.set('#3', { x: 0, y: 30, width: 240, height: 30 });
    boxes.set('#4', { x: 400, y: 230, width: 240, height: 30 });
    const store = new ArrowStore(live);
    store.setDatabase(isNull);
    store.put('a#1', 1, relation(), 1);
    store.put(
      'a#2',
      2,
      {
        ...relation(),
        start: { ...relation().start, brick: '#3' },
        end: { ...relation().end, brick: '#4' },
      },
      1,
    );
    store.update();
    const first = store.get('a#1')?.route[2] ?? 0;
    const second = store.get('a#2')?.route[2] ?? 0;

    expect(Math.abs(second - first)).toBe(LANE_GAP);
  });
});

describe('Lanes', () => {
  // A Z from (0, top) to (200, bottom) through x = 100
  const zed = (top: number, bottom: number) =>
    Float64Array.of(0, top, 100, top, 100, bottom, 200, bottom);

  it('moves a segment over the same heights of another source to the next lane', () => {
    const lanes = new Lanes();
    const a = zed(0, 100);
    const b = zed(50, 150);
    lanes.place(0, 1, a, 4);
    lanes.place(1, 2, b, 4);

    expect(a[2]).toBe(100);
    expect([b[2], b[4]]).toEqual([100 + LANE_GAP, 100 + LANE_GAP]);
  });

  it('shares the lane of its own source, and leaves apart heights alone', () => {
    const lanes = new Lanes();
    const a = zed(0, 100);
    const b = zed(50, 150);
    const c = zed(200, 300);
    lanes.place(0, 1, a, 4);
    lanes.place(1, 1, b, 4);
    lanes.place(2, 2, c, 4);

    expect(b[2]).toBe(100);
    expect(c[2]).toBe(100);
  });

  it('gives a lane back once its route is removed', () => {
    const lanes = new Lanes();
    lanes.place(0, 1, zed(0, 100), 4);
    lanes.remove(0);
    const b = zed(50, 150);
    lanes.place(1, 2, b, 4);

    expect(b[2]).toBe(100);
  });

  it('grows past its first slots', () => {
    const lanes = new Lanes();
    lanes.place(0, 1, zed(0, 100), 4);
    const far = zed(50, 150);
    lanes.place(100, 2, far, 4);

    expect(far[2]).toBe(100 + LANE_GAP);
  });
});
