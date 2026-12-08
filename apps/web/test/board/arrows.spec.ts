// The arrows on the page (docs/specs/arrows.md, Front and criteria 3, 5 and 7): the store routes
// an arrow from its bricks, again when one moves, writes its instances (pieces, corners, heads),
// merges a snapshot under the page's own changes, finds an arrow near a point; the editor saves an
// arrow anchored to a brick created in the same batch, frees the ends of a brick deleted; the
// history undoes both as one step.
import { HEAD_END, SIDE_E, SIDE_W, type ArrowFields } from '@applied/contracts/arrow';
import type { BoardChange, BrickFields } from '@applied/contracts/change';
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
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { History } from '../../src/board/history.js';
import { LiveLayer } from '../../src/board/live-layer.js';

const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

// An arrow from the right side of `from` to the left side of `to`, a head at its end
const between = (from: string | null, to: string | null): PageArrow => ({
  start: { brick: from, side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: to, side: SIDE_W, at: 0.5, x: 400, y: 200 },
  width: 1,
  dashed: false,
  heads: HEAD_END,
  offsets: [null, null, null],
});

// The same as the API gives it, its ends' bricks by id
const apiArrow = (from: number | null, to: number | null): ArrowFields => {
  const arrow = between(null, null);
  return { ...arrow, start: { ...arrow.start, brick: from }, end: { ...arrow.end, brick: to } };
};

const brick = (x: number, y: number): BrickFields => ({
  x,
  y,
  width: 100,
  height: 50,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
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
  const make = () => new ArrowStore((key) => boxes.get(key));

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

  it('leaves an end where it was saved when its brick is gone, and routes it once it comes', () => {
    const store = make();
    boxes.delete('#2');
    store.put('a#1', 1, between('#1', '#2'), 5);
    store.update();

    expect(store.endPlace(between('#1', '#2'), 'end')).toEqual({ x: 400, y: 200 });

    boxes.set('#2', { x: 300, y: 200, width: 100, height: 50 });
    store.retryUnresolved();
    store.update();
    expect(store.endPlace(between('#1', '#2'), 'end')).toEqual({ x: 300, y: 225 });
  });

  it('merges a snapshot under the changes not saved and those read since', () => {
    const store = make();
    store.put('a#1', 1, between('#1', null), 4);
    store.put('a:mine', 9, { ...between(null, null), heads: 0 }, 0);
    store.put('a#3', 3, between('#2', null), 12);
    store.put('a#4', 4, between(null, null), 6);

    store.loadSnapshot(
      {
        ids: [1, 3, 9],
        arrows: [apiArrow(1, 2), apiArrow(null, null), { ...apiArrow(null, null), heads: 3 }],
      },
      10,
      (key) => key === 'a:mine',
    );

    // Baked again; changed since (kept); the page's own (kept); deleted and baked (gone)
    expect(store.get('a#1')?.fields?.end.brick).toBe('#2');
    expect(store.get('a#3')?.fields?.start.brick).toBe('#2');
    expect(store.get('a:mine')?.fields?.heads).toBe(0);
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
    const editor = new BoardEditor(new LiveLayer(0), send, timers);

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
    const editor = new BoardEditor(new LiveLayer(0), () => new Promise(() => undefined), timers);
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
    const editor = new BoardEditor(new LiveLayer(0), () => new Promise(() => undefined), timers);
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
