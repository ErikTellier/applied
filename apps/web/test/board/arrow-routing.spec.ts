// Routing around the bricks on the page (docs/specs/routing-around-bricks.md): the obstacles'
// index finds the bricks near a window, in a chunk (a wide one from a cell to its left, one in
// the chunk to the left) and in the live layer, leaving out frames, hidden copies and the arrow's
// own bricks, the nearest kept past MAX_OBSTACLES; the store routes an arrow near the view around
// a brick, again when a brick moves onto or off its path, keeps today's route out of the routing
// area, and keeps the arrows waiting for the budget on their route.
import { HEAD_ARROW, SIDE_E, SIDE_W } from '@applied/contracts/arrow';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { CLEARANCE, MAX_OBSTACLES, Obstacles } from '../../src/board/arrow-obstacles.js';
import { ArrowStore, type BrickBox, type PageArrow } from '../../src/board/arrows.js';
import { INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
import type { BakedChunk, LiveBrick } from '../../src/board/live-layer.js';

const FLOATS = INSTANCE_BYTES / 4;

const fields = (x: number, y: number, width = 100, height = 60, shape = 0): BrickFields => ({
  locked: false,
  image: '',
  x,
  y,
  width,
  height,
  fill: 0,
  border: 1,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape,
  handSized: false,
  color: 0,
  points: '',
  order: 0,
  groups: [],
  angle: 0,
});

// A chunk holding bricks (x, y, width, height from its corner) with ids from 1
function chunk(cx: number, cy: number, boxes: [number, number, number, number][]): BakedChunk {
  const instances = new ArrayBuffer(boxes.length * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  boxes.forEach(([x, y, w, h], i) => {
    floats.set([x, y, w, h], i * FLOATS);
  });

  return {
    key: `${String(cx)},${String(cy)}`,
    cx,
    cy,
    instances,
    ids: Uint32Array.from(boxes, (_, i) => i + 1),
    texts: undefined as never,
    order: Uint32Array.from(
      Uint32Array.from(boxes, (_, i) => i + 1),
      (_, i) => 0 + i,
    ),
    byId: Uint32Array.from(
      Uint32Array.from(boxes, (_, i) => i + 1),
      (_, i) => i,
    ),
  };
}

// A source of bricks: chunks and live bricks
function source(chunks: BakedChunk[], live: LiveBrick[] = []) {
  return {
    edits: 0,
    live,
    chunkAt: (cx: number, cy: number) => chunks.find((c) => c.cx === cx && c.cy === cy),
    get all() {
      return this.live;
    },
  };
}

const liveBrick = (key: string, id: number | undefined, f: BrickFields | null): LiveBrick => ({
  key,
  id,
  fields: f,
  seq: 0,
  rank: 0,
  slot: 0,
  clip: 0,
  hidden: undefined,
});

// The boxes a query found, shrunk back by the clearance, as [x, y, width, height]
function found(obstacles: Obstacles, count: number): number[][] {
  return Array.from({ length: count }, (_, i) => {
    const [minX = 0, minY = 0, maxX = 0, maxY = 0] = obstacles.boxes.subarray(i * 4, i * 4 + 4);
    return [
      minX + CLEARANCE,
      minY + CLEARANCE,
      maxX - minX - CLEARANCE * 2,
      maxY - minY - CLEARANCE * 2,
    ];
  });
}

describe('Obstacles', () => {
  it('finds the bricks of a chunk meeting a window, by their cells', () => {
    const obstacles = new Obstacles(
      source([
        chunk(0, 0, [
          [100, 100, 100, 60],
          [5000, 5000, 100, 60],
          // A wide brick whose cell lies left of the window
          [200, 400, 900, 60],
        ]),
      ]),
    );
    const count = obstacles.query(600, 0, 800, 500, NaN, NaN, 0, 0, 1, 1);

    expect(found(obstacles, count)).toEqual([[200, 400, 900, 60]]);
    expect(obstacles.indexed).toBe(1);
  });

  it('finds a brick of the chunk to the left overhanging the window', () => {
    const obstacles = new Obstacles(source([chunk(-1, 0, [[CHUNK_SIZE - 50, 100, 200, 60]])]));
    const count = obstacles.query(0, 0, 400, 400, NaN, NaN, 0, 0, 1, 1);

    expect(found(obstacles, count)).toEqual([[-50, 100, 200, 60]]);
  });

  it('leaves out frames, hidden copies and the arrow’s own bricks', () => {
    const baked = chunk(0, 0, [
      [100, 100, 100, 60],
      [300, 100, 0, 0],
      [500, 100, 100, 60],
    ]);
    const obstacles = new Obstacles(
      source(
        [baked],
        [
          liveBrick('#7', 7, fields(100, 300, 400, 300, SHAPE_FRAME)),
          liveBrick('b:1', undefined, fields(700, 100)),
          liveBrick('#9', 9, fields(100, 600)),
        ],
      ),
    );

    // Its own: the baked brick 1 by id, the live brick b:1 by reference
    const count = obstacles.query(0, 0, 1000, 1000, 1, 'b:1', 0, 0, 1, 1);

    expect(found(obstacles, count)).toEqual([
      [500, 100, 100, 60],
      [100, 600, 100, 60],
    ]);
  });

  it('indexes the live bricks again when the layer changed', () => {
    const bricks = source([], [liveBrick('#1', 1, fields(100, 100))]);
    const obstacles = new Obstacles(bricks);

    expect(obstacles.query(0, 0, 300, 300, NaN, NaN, 0, 0, 1, 1)).toBe(1);

    bricks.live = [liveBrick('#1', 1, fields(2000, 2000))];
    // Not changed: the index kept
    expect(obstacles.query(0, 0, 300, 300, NaN, NaN, 0, 0, 1, 1)).toBe(1);

    bricks.edits += 1;
    expect(obstacles.query(0, 0, 300, 300, NaN, NaN, 0, 0, 1, 1)).toBe(0);
  });

  it('keeps the nearest when there are too many', () => {
    const boxes: [number, number, number, number][] = [];

    for (let i = 0; i < 60; i += 1) {
      boxes.push([i * 150, (i % 2) * 400, 100, 60]);
    }

    const obstacles = new Obstacles(source([chunk(0, 0, boxes)]));
    const count = obstacles.query(0, 0, 9000, 500, NaN, NaN, 0, 30, 9000, 30);

    expect(count).toBe(MAX_OBSTACLES);
    // The row on the line (y 0) kept before the row 400 below
    expect(found(obstacles, count).filter(([, y]) => y === 0).length).toBeGreaterThan(25);
  });
});

describe('ArrowStore around the bricks', () => {
  // Two bricks facing each other, a third between them or away, live
  // The clock still, so that a busy machine never spends the routing's budget; the tests of the
  // budget make it run
  beforeEach(() => {
    vi.spyOn(performance, 'now').mockReturnValue(0);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function setup() {
    const boxes = new Map<string, BrickBox>([
      ['#1', { x: 0, y: 0, width: 100, height: 60 }],
      ['#2', { x: 500, y: 0, width: 100, height: 60 }],
      ['#3', { x: 250, y: -10, width: 80, height: 80 }],
    ]);
    const bricks = source(
      [],
      [...boxes].map(([key, box]) =>
        liveBrick(key, Number(key.slice(1)), fields(box.x, box.y, box.width, box.height)),
      ),
    );
    const move = (key: string, x: number, y: number): void => {
      const box = boxes.get(key);

      if (box) {
        box.x = x;
        box.y = y;
        bricks.live = [...boxes].map(([k, b]) =>
          liveBrick(k, Number(k.slice(1)), fields(b.x, b.y, b.width, b.height)),
        );
        bricks.edits += 1;
      }
    };
    const store = new ArrowStore(
      (brick) => boxes.get(typeof brick === 'number' ? `#${String(brick)}` : brick),
      undefined,
      new Obstacles(bricks),
    );
    const arrow: PageArrow = {
      locked: false,
      start: { brick: '#1', side: SIDE_E, at: 0.5, x: 0, y: 0 },
      end: { brick: '#2', side: SIDE_W, at: 0.5, x: 0, y: 0 },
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
    };
    store.put('a#1', 1, arrow, 1);

    return { store, move, bricks };
  }

  const pointsOf = (store: ArrowStore): number => store.get('a#1')?.count ?? 0;
  const view = { minX: -200, minY: -200, maxX: 800, maxY: 300 };

  it("keeps today's route out of the routing area", () => {
    const { store } = setup();
    store.update();

    expect(pointsOf(store)).toBe(2);
  });

  it('routes an arrow near the view around the brick in its way', () => {
    const { store } = setup();
    store.setArea(view);
    store.update();

    expect(pointsOf(store)).toBeGreaterThan(2);
  });

  it('routes it again when the brick moves off its path, and back onto it', () => {
    const { store, move } = setup();
    store.setArea(view);
    store.update();

    move('#3', 250, 600);
    store.touchBrick('#3');
    store.update();
    expect(pointsOf(store)).toBe(2);

    move('#3', 250, -10);
    store.touchBrick('#3');
    store.update();
    expect(pointsOf(store)).toBeGreaterThan(2);
  });

  it('routes it again when the brick in its way arrives after those it links', () => {
    const { store, bricks } = setup();
    const others = bricks.live;
    bricks.live = others.slice(0, 2);
    store.setArea(view);
    store.update();
    expect(pointsOf(store)).toBe(2);

    // Its chunk, above the one of the bricks it links, with a brick anchored to nothing
    const late = chunk(0, -1, [[250, CHUNK_SIZE - 10, 80, 80]]);
    late.ids[0] = 3;
    bricks.chunkAt = (cx, cy) => (cx === 0 && cy === -1 ? late : undefined);
    store.bricksArrived(0, -1, late.ids, late.instances);
    store.update();
    expect(pointsOf(store)).toBeGreaterThan(2);
  });

  it('leaves an arrow as it is when the bricks that arrive are far from it', () => {
    const { store } = setup();
    store.setArea(view);
    store.update();

    const far = chunk(1, 1, [[0, 0, 100, 60]]);
    far.ids[0] = 9;
    store.bricksArrived(1, 1, far.ids, far.instances);
    expect(store.working).toBe(false);
  });

  it('routes the arrows anchored to a brick moved at once, around the others', () => {
    const { store, move } = setup();
    store.setArea(view);
    store.update();

    move('#2', 500, 200);
    store.touchBrick('#2');
    store.update();

    const entry = store.get('a#1');
    expect(entry?.route[(entry.count - 1) * 2]).toBe(500);
    expect(entry?.route[(entry.count - 1) * 2 + 1]).toBe(230);
    expect(store.working).toBe(false);
  });

  it('keeps an arrow waiting for the budget on its route, routed at a later update', () => {
    const { store, move } = setup();
    store.setArea(view);
    store.update();
    const around = pointsOf(store);

    // Every update past its budget at once
    let clock = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1_000));

    try {
      move('#3', 250, 600);
      store.touchBrick('#3');
      store.update();
      expect(pointsOf(store)).toBe(around);
      expect(store.working).toBe(true);
    } finally {
      spy.mockReturnValue(0);
    }

    store.update();
    expect(pointsOf(store)).toBe(2);
    expect(store.working).toBe(false);
  });

  it('routes an arrow whose ends move past the budget plainly, around once they stop', () => {
    const { store, move } = setup();
    store.setArea(view);
    store.update();

    // Its end's brick moved, the budget spent at once: today's route, through the brick
    let clock = 0;
    const spy = vi.spyOn(performance, 'now').mockImplementation(() => (clock += 1_000));

    try {
      move('#2', 510, 0);
      store.touchBrick('#2');
      store.update();
      expect(pointsOf(store)).toBe(2);
      expect(store.working).toBe(true);
    } finally {
      spy.mockReturnValue(0);
    }

    // Its ends still: around the brick in its way
    store.update();
    expect(pointsOf(store)).toBeGreaterThan(2);
    expect(store.working).toBe(false);
  });
});
