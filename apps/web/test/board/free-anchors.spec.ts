// Free anchors on the page (docs/specs/free-anchors.md): an end on another arrow sits on its line
// and follows it, a carried end hangs at its offset from the other end, an arrow dragged slides
// its ends along their hosts, deleting a host frees its guests in the same step, copies keep their
// hosts when copied with them, and the inspector's "Follows its brick" carries or frees an end.
import { HEAD_ARROW, SIDE_E } from '@applied/contracts/arrow';
import type { BrickFields } from '@applied/contracts/change';
import { arrowCopies, copiedArrows } from '../../src/board/arrow-copies.js';
import { ArrowStore, type BrickBox, type PageArrow } from '../../src/board/arrows.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import { History } from '../../src/board/history.js';
import { followsChange } from '../../src/board/inspector-edits.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { movedArrow } from '../../src/board/selection.js';

const timers = {
  now: () => Date.now(),
  setTimeout: (run: () => void, ms: number) => setTimeout(run, ms),
};

type End = PageArrow['start'];

const free = (x: number, y: number): End => ({ brick: null, side: SIDE_E, at: 0.5, x, y });

const arrow = (start: End, end: End): PageArrow => ({
  locked: false,
  role: 0,
  start,
  end,
  width: 1,
  dashed: false,
  startHead: 0,
  endHead: HEAD_ARROW,
  route: 1,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
});

const brick = (x: number, y: number): BrickFields => ({
  locked: false,
  role: 0,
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

// A route's first and last points
const endsOf = (store: ArrowStore, key: string): number[] => {
  const entry = store.get(key);
  const last = ((entry?.count ?? 1) - 1) * 2;
  return [
    entry?.route[0] ?? NaN,
    entry?.route[1] ?? NaN,
    entry?.route[last] ?? NaN,
    entry?.route[last + 1] ?? NaN,
  ];
};

describe('ArrowStore and free anchors', () => {
  const boxes = new Map<string, BrickBox | null>();
  const make = () =>
    new ArrowStore((key: number | string) =>
      boxes.get(typeof key === 'number' ? `#${String(key)}` : key),
    );

  beforeEach(() => {
    boxes.clear();
    boxes.set('#1', { x: 0, y: 0, width: 100, height: 50 });
  });

  it('puts an end on its host at its place along it, and moves it with the host', () => {
    const store = make();
    // A lifeline, straight down from (200, 0) to (200, 400)
    store.put('a:life', undefined, arrow(free(200, 0), free(200, 400)), 1);
    store.put(
      'a:msg',
      undefined,
      arrow(free(0, 100), { brick: null, side: 0, at: 0.25, x: 0, y: 0, arrow: 'a:life' }),
      1,
    );
    store.update();

    expect(endsOf(store, 'a:msg').slice(2)).toEqual([200, 100]);

    // The lifeline moved right: the message's end goes with it
    store.put('a:life', undefined, arrow(free(300, 0), free(300, 400)), 1);
    store.update();

    expect(endsOf(store, 'a:msg').slice(2)).toEqual([300, 100]);
    expect(store.guestsOf('a:life')).toContain('a:msg');
    expect(store.hostChain('a:msg')).toEqual(['a:life']);
  });

  it('finds the arrow near a point and the place along it, not the one excepted', () => {
    const store = make();
    store.put('a:life', undefined, arrow(free(200, 0), free(200, 400)), 1);
    store.update();

    expect(store.hostAt(205, 300, 10, () => false)).toMatchObject({
      key: 'a:life',
      x: 200,
      y: 300,
    });
    expect(store.hostAt(205, 300, 10, () => false)?.at).toBeCloseTo(0.75);
    expect(store.hostAt(205, 300, 10, (key) => key === 'a:life')).toBeUndefined();
    expect(store.hostAt(260, 300, 10, () => false)).toBeUndefined();
  });

  it('hangs a carried end at its offset from the other end, which follows its brick', () => {
    const store = make();
    store.put(
      'a:line',
      undefined,
      arrow(
        { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
        { brick: null, side: 0, at: 0, x: 80, y: 0, carried: true },
      ),
      1,
    );
    store.update();

    expect(endsOf(store, 'a:line')).toEqual([100, 25, 180, 25]);

    boxes.set('#1', { x: 50, y: 100, width: 100, height: 50 });
    store.touchBrick('#1');
    store.update();

    expect(endsOf(store, 'a:line')).toEqual([150, 125, 230, 125]);
  });
});

describe('movedArrow and free anchors', () => {
  it('slides an end on an arrow that stays, and keeps a carried end as it is', () => {
    const fields = arrow(free(0, 100), {
      brick: null,
      side: 0,
      at: 0.25,
      x: 200,
      y: 100,
      arrow: 'a:life',
    });
    const moved = movedArrow(
      { fields },
      0,
      40,
      () => false,
      (_host, at) => ({
        at: at + 0.1,
        x: 200,
        y: 140,
      }),
    );

    expect(moved?.start).toMatchObject({ x: 0, y: 140 });
    expect(moved?.end).toMatchObject({ arrow: 'a:life', at: 0.35, x: 200, y: 140 });

    const line = arrow(
      { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
      { brick: null, side: 0, at: 0, x: 80, y: 0, carried: true },
    );
    // Neither its brick nor itself moves: nothing to change
    expect(movedArrow({ fields: line }, 10, 10, () => false)).toBeUndefined();
    // Its brick moves: the whole moves, the offset kept
    expect(movedArrow({ fields: line }, 10, 10, (key) => key === '#1')?.end).toMatchObject({
      x: 80,
      y: 0,
      carried: true,
    });
  });
});

describe('copies and the inspector with free anchors', () => {
  it('copies an end on an arrow copied with it onto the copy, the host first', () => {
    const host = arrow(free(200, 0), free(200, 400));
    const guest = arrow(free(0, 100), {
      brick: null,
      side: 0,
      at: 0.25,
      x: 200,
      y: 100,
      arrow: 'a:life',
    });
    const copied = copiedArrows(
      [
        { key: 'a:msg', fields: guest, ends: [0, 100, 200, 100] },
        { key: 'a:life', fields: host, ends: [200, 0, 200, 400] },
      ],
      new Map(),
    );
    let n = 0;
    const creates = arrowCopies(copied, [], 20, 20, () => `c${String((n += 1))}`);

    // The host's copy made first, the guest's end on it
    expect(creates[0]?.arrow.end.arrow).toBeUndefined();
    expect(creates[1]?.arrow.end.arrow).toBe(creates[0]?.ref);

    // Copied alone, the end is free where it was, moved with the copy
    const alone = arrowCopies(
      copiedArrows([{ key: 'a:msg', fields: guest, ends: [0, 100, 200, 100] }], new Map()),
      [],
      20,
      20,
      () => 'c',
    );
    expect(alone[0]?.arrow.end).toMatchObject({ brick: null, x: 220, y: 120 });
    expect(alone[0]?.arrow.end.arrow).toBeUndefined();
  });

  it('carries the free end of an arrow with one end anchored, and frees it again', () => {
    const line = arrow({ brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 }, free(180, 25));
    const carried = followsChange(line, [100, 25, 180, 25], true);

    expect(carried?.end).toMatchObject({ brick: null, x: 80, y: 0, carried: true });
    expect(followsChange(line, [100, 25, 180, 25], false)).toBeUndefined();

    const freed = followsChange(
      { ...line, end: carried?.end ?? line.end },
      [100, 25, 180, 25],
      false,
    );
    expect(freed?.end).toMatchObject({ brick: null, x: 180, y: 25 });
    expect(freed?.end?.carried).toBeUndefined();
  });
});

describe('BoardEditor and free anchors', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('frees the ends on an arrow deleted, where they are drawn, and undoes both as one', () => {
    const editor = new BoardEditor(new LiveLayer(), () => new Promise(() => undefined), timers);
    const history = new History(editor);
    history.apply([
      { op: 'create', ref: 'b1', brick: brick(0, 0) },
      { op: 'create', kind: 'arrow', ref: 'a:life', arrow: arrow(free(200, 0), free(200, 400)) },
      {
        op: 'create',
        kind: 'arrow',
        ref: 'a:msg',
        arrow: arrow(
          { brick: 'b1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
          { brick: null, side: 0, at: 0.25, x: 0, y: 0, arrow: 'a:life' },
        ),
      },
    ]);
    editor.arrows.update();

    history.apply([{ op: 'delete', kind: 'arrow', id: 'a:life' }]);
    editor.arrows.update();

    expect(editor.arrowOf('a:msg')?.end).toMatchObject({ brick: null, x: 200, y: 100 });
    expect(editor.arrowOf('a:msg')?.end.arrow ?? null).toBeNull();

    const reverted = history.undo(() => 'again');
    editor.apply(reverted?.changes ?? []);

    expect(editor.arrowOf('a:again')).toBeDefined();
    expect(editor.arrowOf('a:msg')?.end.arrow).toBe('a:again');
  });
});
