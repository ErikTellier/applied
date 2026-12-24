// The frames that clip what they hold (docs/specs/layouts-without-limits.md, step 3), away from the
// GPU: the table the shaders read, a chunk's frames and live ones in it, the nearest clip above a
// brick, four at most; a brick held by a drag seen whole; what is cut met neither by a point nor by
// a marquee; an arrow cut when both its ends are in the frame; the outline a text is cut to.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  CHUNK_SIZE,
  PLACING_CLIP,
  PLACING_HIDDEN,
  PLACING_NAMED,
  type ChunkParents,
} from '@applied/contracts/chunk';
import { ARROW_INSTANCE_FLOATS, ArrowStore, type PageArrow } from '../../src/board/arrows.js';
import {
  CLIP_CELL,
  CLIP_FLOATS,
  clipHolds,
  clipPolygon,
  ClipTable,
  cutBy,
  hiddenBy,
  seenRect,
  seenThrough,
  type ClipBox,
} from '../../src/board/clips.js';
import { CLIP_OFFSET } from '../../src/board/board-bricks.js';
import { FrameChildren } from '../../src/board/frame-children.js';
import { INSTANCE_BYTES, LETTERING_OFFSET } from '../../src/board/gpu-layout.js';
import { brickAt, bricksMeeting, bricksWithin, framesMeeting } from '../../src/board/hit-test.js';
import { clipEdits } from '../../src/board/inspector-edits.js';
import { LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';

const fields = (x: number, y: number, width: number, height: number, more = {}): BrickFields => ({
  x,
  y,
  width,
  height,
  fill: 2,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 5_000,
  groups: [],
  angle: 0,
  locked: false,
  image: '',
  ...more,
});

const frame = (x: number, y: number, width: number, height: number, more = {}): BrickFields =>
  fields(x, y, width, height, { shape: SHAPE_FRAME, order: 10, ...more });

// A chunk at (1, 0): a frame that clips (id 1), a box in it past its right edge (2), a frame in it
// that does not clip (3), a box in that one past both (4), a box in none (5)
const BOXES = [
  [100, 100, 200, 200, SHAPE_FRAME],
  [250, 120, 100, 40, 0],
  [120, 200, 100, 80, SHAPE_FRAME],
  [200, 210, 150, 40, 0],
  [600, 100, 100, 40, 0],
];

function chunk(): BakedChunk & { parents: ChunkParents } {
  const instances = new ArrayBuffer(BOXES.length * INSTANCE_BYTES);
  BOXES.forEach(([x, y, w, h, shape], i) => {
    new Float32Array(instances).set([x, y, w, h].map(Number), (i * INSTANCE_BYTES) / 4);
    new Uint8Array(instances)[i * INSTANCE_BYTES + LETTERING_OFFSET] =
      shape === SHAPE_FRAME ? 1 << 6 : 0;
  });

  return {
    key: '1,0',
    cx: 1,
    cy: 0,
    instances,
    ids: Uint32Array.of(1, 2, 3, 4, 5),
    texts: { offsets: new Uint32Array(6), bytes: new Uint8Array(0) },
    order: Uint32Array.of(10, 20, 30, 40, 50),
    byId: Uint32Array.of(0, 1, 2, 3, 4),
    parents: {
      index: Uint32Array.of(0, 1, 2, 3),
      id: Uint32Array.of(0, 1, 1, 3),
      placing: Uint8Array.of(PLACING_CLIP, 0, 0, 0),
      more: ['', '', '', ''],
      name: ['', '', '', ''],
      style: ['', '', '', ''],
      definition: ['', '', '', ''],
    },
  };
}

// The chunk as the renderer gives it to the layer: its bricks' slots asked first
function loaded(): { layer: LiveLayer; baked: BakedChunk } {
  const layer = new LiveLayer();
  const baked = chunk();
  baked.frames = layer.clips.chunkSlots(baked.parents, baked.ids.length);
  layer.addChunk(baked);
  return { layer, baked };
}

const X = CHUNK_SIZE;
const box = (minX: number, minY: number, maxX: number, maxY: number, radius = 0): ClipBox => ({
  minX,
  minY,
  maxX,
  maxY,
  radius,
});

const arrow = (from: string, to: string | null): PageArrow => ({
  start: { brick: from, side: 1, at: 0.5, x: 0, y: 0 },
  end: { brick: to, side: 3, at: 0.5, x: 900, y: 0 },
  width: 1,
  dashed: false,
  startHead: 0,
  endHead: 0,
  route: 0,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
  locked: false,
});

describe('ClipTable', () => {
  it('gives each brick of a chunk its frame, and finds the one that clips above it', () => {
    const { layer, baked } = loaded();
    const { clips } = layer;

    expect(baked.frames?.[0]).toBe(0);
    expect(baked.frames?.[4]).toBe(0);
    expect(clips.clipping).toBe(1);
    expect(layer.clipsIn(baked, 1)).toMatchObject([{ minX: X + 100, maxX: X + 300, maxY: 300 }]);
    // Through the frame that does not clip
    expect(layer.clipsIn(baked, 3)).toEqual(layer.clipsIn(baked, 1));
    expect(layer.clipsIn(baked, 4)).toEqual([]);
  });

  it('writes a frame as the shaders read it: its cell, its place in it, its size', () => {
    const table = new ClipTable();
    table.setFrame('#7', frame(-100, CLIP_CELL + 30, 300, 200, { clip: true }));
    table.refresh();
    const at = (table.slotOf(7) - 1) * CLIP_FLOATS;

    expect([...table.data.subarray(at, at + 6)]).toEqual([-1, 1, CLIP_CELL - 100, 30, 300, 200]);
    expect(table.data[at + 6]).toBeGreaterThanOrEqual(0);

    table.setFrame('#7', frame(-100, CLIP_CELL + 30, 300, 200));
    expect(table.data[at + 6]).toBe(-2);
    expect(table.clipping).toBe(0);
  });

  it('keeps the four innermost clips', () => {
    const table = new ClipTable();

    for (let id = 1; id <= 6; id += 1) {
      const parent = id === 1 ? {} : { parent: id - 1 };
      table.setFrame(`#${String(id)}`, frame(id * 10, 0, 500, 500, { clip: true, ...parent }));
    }

    expect(table.clipsOf(table.slotOf(6)).map((clip) => clip.minX)).toEqual([60, 50, 40, 30]);
  });

  it('fades what a frame holds by every opacity above it, a brick faded on its own too', () => {
    const table = new ClipTable();
    table.setFrame('#1', frame(0, 0, 500, 500, { styleMore: 'opacity:50' }));
    table.setFrame('#2', frame(0, 0, 400, 400, { parent: 1, styleMore: 'opacity:40' }));
    table.setFrame('#3', frame(0, 0, 300, 300, { parent: 2 }));
    table.refresh();

    expect(table.fadeOf(0)).toBe(1);
    expect(table.fadeOf(table.slotOf(1))).toBeCloseTo(0.5);
    expect(table.fadeOf(table.slotOf(3))).toBeCloseTo(0.2);
    // Nothing is cut by a frame that only fades
    expect(table.clipsOf(table.slotOf(3))).toEqual([]);

    // A frame faded writes its slot alone: what it holds keeps its own
    const held = table.slotOf(3);
    table.setFrame('#1', frame(0, 0, 500, 500));
    table.refresh();
    expect(table.slotOf(3)).toBe(held);
    expect(table.fadeOf(held)).toBeCloseTo(0.4);
  });

  it('cuts along the four corners of a frame', () => {
    const table = new ClipTable();
    const styleMore = 'corners:100,0,0,0';
    table.setFrame('#1', frame(0, 0, 200, 200, { clip: true, styleMore }));
    const [clip] = table.clipsOf(table.slotOf(1));

    expect(clip && clipHolds(clip, 10, 10)).toBe(false);
    expect(clip && clipHolds(clip, 195, 5)).toBe(true);
  });

  it('keeps one slot for a frame made here once it has its id, and grows', () => {
    const table = new ClipTable();
    table.setFrame('b:1', frame(0, 0, 10, 10, { clip: true }));
    const slot = table.slotOf('b:1');
    table.identify('b:1', 900);
    expect(table.slotOf(900)).toBe(slot);

    for (let id = 1; id <= 1_200; id += 1) {
      table.slotOf(id);
    }

    expect(table.data.length).toBeGreaterThanOrEqual(1_201 * CLIP_FLOATS);
    expect(table.clipsOf(slot)).toHaveLength(1);
  });

  it('finds the innermost frame two bricks share', () => {
    const { layer } = loaded();
    const { clips } = layer;
    expect(clips.shared(clips.slotOf(3), clips.slotOf(1))).toBe(clips.slotOf(1));
    expect(clips.shared(clips.slotOf(3), 0)).toBe(0);
  });
});

describe('the outlines', () => {
  it('cuts a corner round', () => {
    const round = box(0, 0, 100, 100, 20);
    expect(clipHolds(round, 2, 2)).toBe(false);
    expect(clipHolds(round, 6, 6)).toBe(true);
    expect(clipHolds(round, 50, 0)).toBe(true);
    expect(cutBy([round], { x: 0, y: 0, width: 50, height: 50, angle: 0 })).toBe(true);
    expect(cutBy([box(0, 0, 100, 100)], { x: 0, y: 0, width: 100, height: 50, angle: 0 })).toBe(
      false,
    );
  });

  it('tells what is seen of a brick through them all', () => {
    const brick = { x: 80, y: 10, width: 60, height: 20, angle: 0 };
    expect(seenRect([box(0, 0, 100, 100), box(0, 15, 200, 200)], brick)).toEqual({
      minX: 80,
      minY: 15,
      maxX: 100,
      maxY: 30,
    });
    expect(seenRect([box(0, 0, 70, 100)], brick)).toBeUndefined();
  });

  it('makes one polygon of them, and of a brick they cut', () => {
    expect(clipPolygon([box(0, 0, 100, 100), box(50, 20, 200, 60)])).toEqual(
      expect.arrayContaining([
        { x: 50, y: 20 },
        { x: 100, y: 20 },
        { x: 100, y: 60 },
        { x: 50, y: 60 },
      ]),
    );
    expect(clipPolygon([box(0, 0, 10, 10), box(20, 0, 30, 10)])).toEqual([]);
    const triangle = [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 0, y: 20 },
    ];
    expect(clipPolygon([box(-5, -5, 100, 10)], triangle)).toHaveLength(4);
  });
});

describe('what is cut', () => {
  it('is met neither by a point, nor by a marquee, nor as a frame to drop in', () => {
    const { layer } = loaded();

    expect(brickAt(layer, X + 280, 130)?.key).toBe('#2');
    expect(brickAt(layer, X + 330, 130)).toBeUndefined();
    const keys = (x0: number, x1: number): string[] =>
      bricksWithin(layer, { minX: X + x0, minY: 110, maxX: X + x1, maxY: 170 }).map((h) => h.key);
    // Round what is seen of it; round what is cut
    expect(keys(240, 305)).toEqual(['#2']);
    expect(keys(305, 400)).toEqual([]);
    expect(
      bricksMeeting(layer, { minX: X + 240, minY: 110, maxX: X + 400, maxY: 170 }).find(
        (met) => met.key === '#2',
      )?.clips,
    ).toHaveLength(1);

    layer.put('#3', 3, frame(X + 250, 200, 200, 80, { parent: 1 }), 0);
    const at = (x: number): string[] =>
      framesMeeting(layer, { minX: X + x, minY: 220, maxX: X + x, maxY: 220 }).map((f) => f.key);
    expect(at(280)).toContain('#3');
    expect(at(400)).toEqual([]);
  });

  it('is whole while a drag holds it, and cut again after', () => {
    const { layer } = loaded();
    const slot = (key: string): number => {
      const brick = layer.get(key);
      return layer.instances[((brick?.slot ?? 0) * INSTANCE_BYTES) / 4] === undefined
        ? -1
        : (brick?.clip ?? -1);
    };
    layer.put('#2', 2, fields(X + 260, 120, 100, 40, { parent: 1 }), 0);
    const own = layer.clips.slotOf(1);
    expect(slot('#2')).toBe(own);
    // Its instance says so too, after its rank
    expect(layer.instances[CLIP_OFFSET / 4]).toBe(own);

    const held = new Set(['#2']);
    layer.hold(held);
    expect(slot('#2')).toBe(0);
    expect(brickAt(layer, X + 350, 130)?.key).toBe('#2');
    layer.hold(undefined);
    expect(slot('#2')).toBe(own);

    // Dragged with its frame, it stays cut by it
    layer.put('#1', 1, frame(X + 100, 100, 200, 200, { clip: true }), 0);
    layer.hold(new Set(['#1', '#2']));
    expect(slot('#2')).toBe(own);
  });

  it('goes back to its chunk with what it says there', () => {
    const { layer, baked } = loaded();
    layer.put('#1', 1, frame(X + 100, 100, 200, 200), 0);
    expect(layer.clipsIn(baked, 1)).toEqual([]);
    layer.remove('#1');
    expect(layer.clipsIn(baked, 1)).toHaveLength(1);
    expect(layer.bakedFields(1)).toMatchObject({ clip: true });
    expect(layer.bakedFields(1)).not.toHaveProperty('parent');
  });
});

describe('the arrows', () => {
  it('are cut when both their ends are in the frame, and only there', () => {
    const places = new Map<number | string, number>([
      [2, 0],
      [4, 400],
      [5, 800],
    ]);
    const store = new ArrowStore((key) =>
      places.has(key)
        ? { x: places.get(key) ?? 0, y: 0, width: 100, height: 40, shape: 0, angle: 0, look: 0 }
        : undefined,
    );
    store.put('a#1', 1, arrow('#2', '#4'), 1);
    store.put('a#2', 2, arrow('#2', '#5'), 1);
    store.put('a#3', 3, arrow('#2', null), 1);
    store.update();
    const { clips } = loaded().layer;
    const within = new Map([
      ['#2', clips.slotOf(1)],
      ['#4', clips.slotOf(3)],
    ]);
    const cuts = (): (number | undefined)[] =>
      ['a#1', 'a#2', 'a#3'].map((key) => {
        const entry = store.get(key);
        return store.instances[(entry?.first ?? 0) * ARROW_INSTANCE_FLOATS + 15];
      });

    store.reclip(within, clips);
    store.update();
    expect(cuts()).toEqual([clips.slotOf(1), 0, 0]);

    store.reclip(new Map(), clips);
    store.update();
    expect(cuts()).toEqual([0, 0, 0]);
  });
});

// Hidden (docs/specs/layers-and-modes.md, item 27): a slot that holds no point, or the frame's own
describe('what is hidden', () => {
  it('hides a live brick, then shows it, its baked neighbours left as they are', () => {
    const { layer, baked } = loaded();
    layer.put('#5', 5, fields(X + 600, 100, 100, 40, { hidden: true }), 2);

    const clips = layer.clipsAt('#5', layer.get('#5')?.fields ?? {});
    expect(hiddenBy(clips)).toBe(true);
    expect(layer.clips.hidesAll(layer.get('#5')?.clip ?? 0)).toBe(true);
    expect(seenThrough(clips, X + 620, 110)).toBe(false);
    expect(seenRect(clips, fields(X + 600, 100, 100, 40))).toBeUndefined();
    expect(clipPolygon(clips)).toEqual([]);
    expect([...layer.hiddenBricks()]).toEqual(['#5']);
    expect(hiddenBy(layer.clipsIn(baked, 1))).toBe(false);

    layer.put('#5', 5, fields(X + 600, 100, 100, 40, { hidden: false }), 3);
    expect(layer.clipsAt('#5', layer.get('#5')?.fields ?? {})).toEqual([]);
    expect([...layer.hiddenBricks()]).toEqual([]);
  });

  it('hides all a hidden frame holds, at any depth, and gives its clip back', () => {
    const { layer, baked } = loaded();
    const own = frame(X + 100, 100, 200, 200, { clip: true });
    layer.put('#1', 1, { ...own, hidden: true }, 2);

    for (const index of [1, 2, 3]) {
      expect(hiddenBy(layer.clipsIn(baked, index))).toBe(true);
    }

    expect(layer.clipsIn(baked, 4)).toEqual([]);
    // What the shaders read: sides below zero
    layer.clips.refresh();
    expect(layer.clips.data[(layer.clips.slotOf(3) - 1) * CLIP_FLOATS + 4]).toBeLessThan(0);

    layer.put('#1', 1, own, 3);
    expect(layer.clipsIn(baked, 3)).toMatchObject([{ minX: X + 100, maxX: X + 300 }]);
    layer.clips.refresh();
    expect(layer.clips.data[(layer.clips.slotOf(3) - 1) * CLIP_FLOATS + 4]).toBe(100);
  });

  it('reads a hidden brick from its chunk, its name too', () => {
    const layer = new LiveLayer();
    const baked = chunk();
    baked.parents = {
      index: Uint32Array.of(0, 4),
      id: Uint32Array.of(0, 0),
      placing: Uint8Array.of(PLACING_HIDDEN, PLACING_HIDDEN | PLACING_NAMED),
      more: ['', ''],
      name: ['', 'Invoice'],
      style: ['', ''],
      definition: ['', ''],
    };
    baked.frames = layer.clips.chunkSlots(baked.parents, baked.ids.length);
    layer.addChunk(baked);

    expect(hiddenBy(layer.clipsIn(baked, 4))).toBe(true);
    expect(layer.clipsIn(baked, 1)).toEqual([]);
    expect([...layer.hiddenBricks()]).toEqual(['#1', '#5']);
  });

  it('is not met, in a chunk or live', () => {
    const { layer } = loaded();
    const rect = { minX: X + 500, minY: 0, maxX: X + 800, maxY: 400 };
    expect(brickAt(layer, X + 620, 110)?.key).toBe('#5');

    layer.put('#5', 5, fields(X + 600, 100, 100, 40, { hidden: true }), 2);
    expect(brickAt(layer, X + 620, 110)).toBeUndefined();
    expect(bricksWithin(layer, rect)).toEqual([]);
    expect(bricksMeeting(layer, rect)).toEqual([]);

    layer.put('#1', 1, frame(X + 100, 100, 200, 200, { hidden: true }), 2);
    expect(framesMeeting(layer, { minX: X, minY: 0, maxX: X + 500, maxY: 500 })).toEqual([]);
  });

  it('hides an arrow by its own, by an end, by the arrow it is on', () => {
    const store = new ArrowStore(() => ({ x: 0, y: 0, width: 100, height: 40 }));
    const { clips } = new LiveLayer();
    const slots = (): (number | undefined)[] =>
      ['a#1', 'a#2', 'a#3'].map((key) => {
        const entry = store.get(key);
        return store.instances[(entry?.first ?? 0) * ARROW_INSTANCE_FLOATS + 15];
      });
    store.reclip(new Map(), clips);
    store.put('a#1', 1, arrow('#2', '#4'), 1);
    store.put('a#2', 2, arrow('#5', '#4'), 1);
    const on = arrow('#5', null);
    store.put('a#3', 3, { ...on, end: { ...on.end, arrow: 'a#1' } }, 1);
    store.update();
    expect(slots()).toEqual([0, 0, 0]);

    // By its end
    const nothing = clips.hiddenSlot;
    store.reclip(new Map([['#2', nothing]]), clips);
    store.update();
    expect(slots()).toEqual([nothing, 0, nothing]);

    store.reclip(new Map(), clips);
    store.put('a#2', 2, { ...arrow('#5', '#4'), hidden: true, name: 'Flow' }, 2);
    store.update();
    expect(slots()).toEqual([0, nothing, 0]);
    expect(store.get('a#2')?.fields).toMatchObject({ hidden: true, name: 'Flow' });
    expect(store.hiddenKeys()).toEqual(['a#2']);

    // By a brick the page does not hold
    store.reclip(new Map(), clips, new Set([1]));
    store.update();
    expect(slots()).toEqual([nothing, nothing, nothing]);
  });
});

describe('the setting', () => {
  it('changes the frames alone, those that need it', () => {
    const picked = [
      { key: '#1', fields: frame(0, 0, 10, 10) },
      { key: '#2', fields: frame(0, 0, 10, 10, { clip: true }) },
      { key: '#3', fields: fields(0, 0, 10, 10) },
      { key: '#4', fields: frame(0, 0, 10, 10, { locked: true }) },
    ];
    expect(clipEdits(picked, true)).toEqual([{ op: 'update', id: 1, fields: { clip: true } }]);
    expect(clipEdits(picked, false)).toEqual([{ op: 'update', id: 2, fields: { clip: false } }]);
  });

  it('gives a frame that only clips no parent', () => {
    const children = new FrameChildren();
    const { ids, parents } = chunk();
    children.addChunk(ids, parents);
    expect([...children.bakedIn(0)]).toEqual([]);
    expect([...children.bakedIn(1)]).toEqual([2, 3]);
  });
});
