// The arrows on the page (docs/specs/arrows.md, Front and criteria 3, 5 and 7): the store routes
// an arrow from its bricks, again when one moves, writes its instances (pieces, corners, heads),
// merges a snapshot under the page's own changes, finds an arrow near a point; the editor saves an
// arrow anchored to a brick created in the same batch, frees the ends of a brick deleted; the
// history undoes both as one step.
import {
  decodeArrowColumns,
  encodeArrows,
  HEAD_ARROW,
  SIDE_E,
  SIDE_W,
  type ArrowFields,
} from '@applied/contracts/arrow';
import type { BoardChange, BrickFields } from '@applied/contracts/change';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import {
  ARROW_INSTANCE_FLOATS,
  ArrowStore,
  KIND_ARC,
  KIND_HEAD,
  KIND_NONE,
  KIND_SEGMENT,
  type BrickBox,
  type PageArrow,
} from '../../src/board/arrows.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';

const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

// An arrow from the right side of `from` to the left side of `to`, a head at its end
// A snapshot's columns, as the page reads it from the API
const snapshotOf = (ids: number[], arrows: ArrowFields[]) =>
  decodeArrowColumns(encodeArrows(ids, arrows));

// A brick's floats in a chunk's instances
const CHUNK_FLOATS = INSTANCE_BYTES / 4;

const between = (from: string | null, to: string | null): PageArrow => ({
  locked: false,
  start: { brick: from, side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: to, side: SIDE_W, at: 0.5, x: 400, y: 200 },
  width: 1,
  dashed: false,
  startHead: 0,
  endHead: HEAD_ARROW,
  route: 0,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
});

// The same as the API gives it, its ends' bricks by id
const apiArrow = (from: number | null, to: number | null): ArrowFields => {
  const { start, end, ...arrow } = between(null, null);
  const at = (e: typeof start, brick: number | null) => ({
    brick,
    side: e.side,
    at: e.at,
    x: e.x,
    y: e.y,
  });
  return { ...arrow, start: at(start, from), end: at(end, to) };
};

const brick = (x: number, y: number): BrickFields => ({
  locked: false,
  image: '',
  x,
  y,
  width: 100,
  height: 50,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
});

// The kinds of the instances an arrow uses
const kinds = (store: ArrowStore, key: string): number[] => {
  const entry = store.get(key);
  const found: number[] = [];

  for (let i = 0; i < (entry?.capacity ?? 0); i += 1) {
    const kind = store.instances[((entry?.first ?? 0) + i) * ARROW_INSTANCE_FLOATS + 8] ?? -1;

    if (kind !== KIND_NONE) {
      found.push(kind);
    }
  }

  return found;
};

describe('ArrowStore', () => {
  const boxes = new Map<string, BrickBox | null>();
  // The live boxes by key; a saved brick asked by id
  const live = (brick: number | string) =>
    boxes.get(typeof brick === 'number' ? `#${String(brick)}` : brick);
  const make = () => new ArrowStore(live);

  beforeEach(() => {
    boxes.clear();
    boxes.set('#1', { x: 0, y: 0, width: 100, height: 50 });
    boxes.set('#2', { x: 300, y: 200, width: 100, height: 50 });
  });

  it('routes an arrow between its bricks, its pieces, corners and head written', () => {
    const store = make();
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();
    const entry = store.get('a#1');

    // From the middle of #1's right side to the middle of #2's left side, a Z
    expect(entry?.count).toBe(4);
    expect([...(entry?.route.subarray(0, 2) ?? [])]).toEqual([100, 25]);
    expect([...(entry?.route.subarray(6, 8) ?? [])]).toEqual([300, 225]);
    expect(kinds(store, 'a#1')).toEqual([
      KIND_SEGMENT,
      KIND_ARC,
      KIND_SEGMENT,
      KIND_ARC,
      KIND_SEGMENT,
      KIND_HEAD,
    ]);
    expect(store.dirty).toBe(true);
  });

  it('routes the arrows anchored to a brick again when it moves, those only', () => {
    const store = make();
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.put('a#2', 2, between(null, null), 5);
    store.update();
    const other = store.get('a#2')?.route.slice();

    boxes.set('#2', { x: 300, y: 400, width: 100, height: 50 });
    store.touchBrick('#2');
    expect(store.pending).toBe(true);
    store.update();

    expect([...(store.get('a#1')?.route.subarray(6, 8) ?? [])]).toEqual([300, 425]);
    expect(store.get('a#2')?.route).toEqual(other);
    expect(store.anchoredTo('#2')).toEqual(['a#1']);
  });

  it('draws no arrow before the page holds its bricks, and routes it once they come', () => {
    const store = make();
    boxes.delete('#2');
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();

    expect(store.get('a#1')?.count).toBe(0);
    expect(store.used).toBe(0);
    expect(store.endPlace(between('#1', '#2'), 'end')).toEqual({ x: 400, y: 200 });

    boxes.set('#2', { x: 300, y: 200, width: 100, height: 50 });
    store.touchBrick('#2');
    store.update();
    expect(store.get('a#1')?.count).toBeGreaterThan(1);
    expect(store.endPlace(between('#1', '#2'), 'end')).toEqual({ x: 300, y: 225 });
  });

  it('frees the end of a brick deleted, at the place it was saved', () => {
    const store = make();
    boxes.set('#2', null);
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();

    expect(store.get('a#1')?.count).toBeGreaterThan(1);
    expect(store.endPlace(between('#1', '#2'), 'end')).toEqual({ x: 400, y: 200 });
  });

  it('reads the bricks of a chunk arrived, those with arrows only, and routes their arrows', () => {
    boxes.clear();
    const store = make();
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();
    expect(store.get('a#1')?.count).toBe(0);

    // A chunk at (1, 0): bricks 1, 2 and 7, x, y, width, height first of each instance's floats
    const floats = new Float32Array(3 * CHUNK_FLOATS);
    floats.set([10, 20, 100, 50], 0);
    floats.set([300, 220, 100, 50], CHUNK_FLOATS);
    floats.set([900, 900, 40, 40], 2 * CHUNK_FLOATS);
    store.bricksArrived(1, 0, new Uint32Array([1, 2, 7]), floats.buffer);

    expect(store.bakedBox(1)).toEqual({
      x: CHUNK_SIZE + 10,
      y: 20,
      width: 100,
      height: 50,
      shape: 0,
      angle: 0,
      look: 0,
    });
    expect(store.bakedBox(7)).toBeUndefined();

    // A brick hidden in its chunk (drawn by the live layer) is read from the layer
    const hidden = new ArrowStore(
      () => undefined,
      () => ({ x: 5, y: 6, width: 70, height: 30 }),
    );
    hidden.put('a#1', 1, between('#1', null), 5);
    const zero = new Float32Array(CHUNK_FLOATS);
    zero.set([10, 20, 0, 0]);
    hidden.bricksArrived(0, 0, new Uint32Array([1]), zero.buffer);
    expect(hidden.bakedBox(1)).toEqual({
      x: 5,
      y: 6,
      width: 70,
      height: 30,
      shape: 0,
      angle: 0,
      look: 0,
    });
    expect(store.pending).toBe(true);
    store.update();
    expect(store.endPlace(between('#1', '#2'), 'start')).toEqual({ x: CHUNK_SIZE + 110, y: 45 });
  });

  it('tells apart two bricks whose ids share a bit of what is read before the map', () => {
    boxes.clear();
    const store = make();
    const far = 2 ** 20 + 1;
    store.put('a#1', 1, between(`#${String(far)}`, null), 5);

    const floats = new Float32Array(2 * CHUNK_FLOATS);
    floats.set([10, 20, 100, 50], 0);
    floats.set([300, 220, 100, 50], CHUNK_FLOATS);
    store.bricksArrived(0, 0, new Uint32Array([1, far]), floats.buffer);

    expect(store.bakedBox(1)).toBeUndefined();
    expect(store.bakedBox(far)).toMatchObject({ x: 300, y: 220, width: 100, height: 50 });
  });

  it('looks a saved brick up once, when an arrow is first anchored to it, never while a snapshot loads', () => {
    boxes.clear();
    const looked: number[] = [];
    const store = new ArrowStore(live, (id) => {
      looked.push(id);
      return { x: id * 1000, y: 0, width: 100, height: 50 };
    });
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.put('a#1', 1, { ...between('#1', '#2'), dashed: true }, 6);
    store.put('a#2', 2, between('#2', null), 6);
    expect(looked).toEqual([1, 2]);

    store.loadSnapshot(snapshotOf([3], [apiArrow(9, null)]), 7, () => false);
    expect(looked).toEqual([1, 2]);
  });

  it('keeps drawing an arrow drawn to a brick saved before it, once the brick leaves the live layer', () => {
    // A brick created on the page (`n-1`), saved as #7 before any arrow names it: the page goes
    // on naming it by its reference, which the live layer finds while it holds the brick
    boxes.set('n-1', { x: 0, y: 0, width: 100, height: 50 });
    const store = new ArrowStore(live, (id) =>
      id === 7 ? { x: 0, y: 0, width: 100, height: 50 } : undefined,
    );
    store.renameBrick('n-1', '#7');
    store.put('a:draft', undefined, between('n-1', '#2'), 0);
    store.update();
    expect(store.get('a:draft')?.count).toBe(4);

    // Baked, it leaves the live layer while the arrow is drawn, then the arrow is created: each
    // routed from the brick's chunk, instead of vanishing until the next snapshot
    boxes.delete('n-1');
    store.put('a:draft', undefined, between('n-1', '#2'), 0);
    store.update();
    expect(store.get('a:draft')?.count).toBe(4);

    store.remove('a:draft');
    store.put('a:new', undefined, between('n-1', '#2'), 0);
    store.update();
    const entry = store.get('a:new');
    expect(entry?.count).toBe(4);
    expect([...(entry?.route.subarray(0, 2) ?? [])]).toEqual([100, 25]);
    expect(entry?.fields?.start.brick).toBe('#7');
  });

  it('writes each instance from its own chunk, and nothing when the origin moves', () => {
    const store = make();
    boxes.set('#1', { x: CHUNK_SIZE + 10, y: 0, width: 100, height: 50 });
    boxes.set('#2', { x: CHUNK_SIZE + 300, y: 200, width: 100, height: 50 });
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();
    store.clean();

    // The first piece, from #1's right side: chunk (1, 0), its start 110 units from its corner
    expect([...store.instances.subarray(0, 2)]).toEqual([110, 25]);
    expect([...store.instances.subarray(12, 14)]).toEqual([1, 0]);

    store.setOrigin(5 * CHUNK_SIZE, 3 * CHUNK_SIZE);
    store.update();
    expect(store.origin).toEqual({ x: 5 * CHUNK_SIZE, y: 3 * CHUNK_SIZE });
    expect(store.dirty).toBe(false);
  });

  it('sends only the instances written since the last clean', () => {
    const store = make();
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.put('a#2', 2, between('#2', '#1'), 5);
    store.update();
    store.clean();
    expect([store.dirtyFrom, store.dirtyTo]).toEqual([Infinity, 0]);

    store.put('a#2', 2, { ...between('#2', '#1'), dashed: true }, 6);
    store.update();
    const second = store.get('a#2');
    expect([store.dirtyFrom, store.dirtyTo]).toEqual([
      second?.first,
      (second?.first ?? 0) + (second?.capacity ?? 0),
    ]);
    expect(store.dirtyFrom).toBeGreaterThan(0);
  });

  it('sends the arrows written far apart as their own ranges, not the span between them', () => {
    const store = make();

    for (let id = 1; id <= 3; id += 1) {
      store.put(`a#${String(id)}`, id, between('#1', '#2'), 5);
    }

    store.update();
    store.clean();
    store.put('a#1', 1, { ...between('#1', '#2'), dashed: true }, 6);
    store.put('a#3', 3, { ...between('#1', '#2'), dashed: true }, 6);
    store.update();
    const ranges = (key: string) => {
      const entry = store.get(key);
      return [entry?.first ?? 0, (entry?.first ?? 0) + (entry?.capacity ?? 0)];
    };

    expect(store.dirtyCount).toBe(2);
    expect([...store.dirtyRanges.subarray(0, 4)]).toEqual([...ranges('a#1'), ...ranges('a#3')]);
  });

  it('merges a snapshot under the changes not saved and those read since', () => {
    const store = make();
    store.put('a#1', 1, between('#1', null), 4);
    store.put('a:mine', 9, { ...between(null, null), endHead: 0 }, 0);
    store.put('a#3', 3, between('#2', null), 12);
    store.put('a#4', 4, between(null, null), 6);

    store.loadSnapshot(
      snapshotOf(
        [1, 3, 9],
        [apiArrow(1, 2), apiArrow(null, null), { ...apiArrow(null, null), startHead: HEAD_ARROW }],
      ),
      10,
      (key) => key === 'a:mine',
    );

    // Baked again; changed since (kept); the page's own (kept); deleted and baked (gone)
    expect(store.get('a#1')?.fields?.end.brick).toBe('#2');
    expect(store.get('a#3')?.fields?.start.brick).toBe('#2');
    expect(store.get('a:mine')?.fields?.endHead).toBe(0);
    expect(store.get('a#4')).toBeUndefined();
  });

  it('finds the arrow whose line is near a point, and those a rectangle holds', () => {
    const store = make();
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();

    expect(store.arrowAt(110, 28, 6)).toBe('a#1');
    expect(store.arrowAt(110, 40, 6)).toBeUndefined();
    expect(store.arrowsWithin({ minX: 90, minY: 0, maxX: 310, maxY: 250 })).toEqual(['a#1']);
    expect(store.arrowsWithin({ minX: 90, minY: 0, maxX: 200, maxY: 250 })).toEqual([]);
  });

  it('draws nothing more of an arrow removed, and packs the buffer once mostly unused', () => {
    const store = make();

    for (let i = 1; i <= 400; i += 1) {
      store.put(`a#${String(i)}`, i, between('#1', '#2'), 5);
    }

    store.update();
    const used = store.used;

    for (let i = 1; i <= 390; i += 1) {
      store.remove(`a#${String(i)}`);
    }

    store.touchBrick('#1');
    store.update();

    expect(store.used).toBeLessThan(used / 10);
    expect(kinds(store, 'a#400')).toHaveLength(6);
  });
});

describe('BoardEditor and arrows', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('saves an arrow anchored to a brick created in the same batch, the brick first', async () => {
    const sent: BoardChange[][] = [];
    const send = vi.fn((changes: BoardChange[]) => {
      sent.push(changes);
      return Promise.resolve({ seq: 7, ids: { b1: 40, 'a:x': 70 } });
    });
    const editor = new BoardEditor(new LiveLayer(), send, timers);

    editor.apply([{ op: 'create', ref: 'b1', brick: brick(0, 0) }]);
    editor.apply([
      { op: 'create', ref: 'b2', brick: brick(300, 200) },
      { op: 'create', kind: 'arrow', ref: 'a:x', arrow: between('b1', 'b2') },
    ]);
    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);

    expect(sent[0]?.map((change) => change.op + ('kind' in change ? ' arrow' : ''))).toEqual([
      'create',
      'create',
      'create arrow',
    ]);
    expect(sent[0]?.[2]).toMatchObject({
      arrow: {
        start: { brick: 'b1', x: 100, y: 25 },
        end: { brick: 'b2', x: 300, y: 225 },
      },
    });
    // Saved: the arrow known by its id, its ends naming the bricks by theirs
    expect(editor.arrows.get('a:x')?.id).toBe(70);
    expect(editor.arrowOf('a:x')?.start.brick).toBe('#40');
  });

  it('frees the ends anchored to a brick deleted, where they are, and undoes both as one', () => {
    const editor = new BoardEditor(new LiveLayer(), () => new Promise(() => undefined), timers);
    const history = new History(editor);
    history.apply([
      { op: 'create', ref: 'b1', brick: brick(0, 0) },
      { op: 'create', ref: 'b2', brick: brick(300, 200) },
      { op: 'create', kind: 'arrow', ref: 'a:x', arrow: between('b1', 'b2') },
    ]);
    editor.arrows.update();

    history.apply([{ op: 'delete', id: 'b2' }]);

    expect(editor.arrowOf('a:x')?.end).toMatchObject({ brick: null, x: 300, y: 225 });
    expect(editor.arrowOf('a:x')?.start.brick).toBe('b1');

    const reverted = history.undo(() => 'again');
    editor.apply(reverted?.changes ?? []);

    // The brick made again, the arrow anchored to it again
    expect(editor.fieldsOf('again')).toMatchObject({ x: 300, y: 200 });
    expect(editor.arrowOf('a:x')?.end.brick).toBe('again');
  });

  it('deletes an arrow and puts it back with an undo', () => {
    const editor = new BoardEditor(new LiveLayer(), () => new Promise(() => undefined), timers);
    const history = new History(editor);
    history.apply([{ op: 'create', kind: 'arrow', ref: 'a:x', arrow: between(null, null) }]);
    history.apply([{ op: 'delete', kind: 'arrow', id: 'a:x' }]);

    expect(editor.arrowOf('a:x')).toBeUndefined();

    const reverted = history.undo(() => 'n1');
    editor.apply(reverted?.changes ?? []);

    expect(reverted?.keys).toEqual(['a:n1']);
    expect(editor.arrowOf('a:n1')).toEqual(between(null, null));
  });
});
