// The graph layouts on the page (docs/specs/auto-layout.md, Front): a frame set to Tree places its
// children from the arrows between them and sets the links' sides and routes in the same batch; an
// arrow drawn between two children lays the frame out again; a child added with its link is
// placed; the bricks moved are kept for their glide, and the editor draws them gliding while the
// queue saves their places. In Layers, a link that skips a layer gets the bends of its lane
// (docs/specs/layers-long-edges.md), and arranging the graph again leaves them.
import {
  SIDE_E,
  SIDE_N,
  SIDE_S,
  SIDE_W,
  ROUTE_ELBOW,
  ROUTE_STRAIGHT,
} from '@applied/contracts/arrow';
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BoardChange, BrickFields } from '@applied/contracts/change';
import {
  DEFAULT_LAYOUT,
  LAYOUT_LAYERS,
  LAYOUT_RADIAL,
  LAYOUT_TREE,
  packLayout,
} from '@applied/contracts/layout';
import type { PageArrow } from '../../src/board/arrows.js';
import { BoardEditor, type EditChange } from '../../src/board/board-editor.js';
import { SEND_EVERY_MS } from '../../src/board/change-queue.js';
import { Layouts, type LayoutWorld } from '../../src/board/layouts.js';
import { LiveLayer } from '../../src/board/live-layer.js';

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  role: 0,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 40,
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
  order: 10,
  groups: [],
  angle: 0,
  ...changes,
});

const arrow = (from: string, to: string): PageArrow => ({
  locked: false,
  role: 0,
  start: { brick: from, side: SIDE_E, at: 0.5, x: 0, y: 0 },
  end: { brick: to, side: SIDE_W, at: 0.5, x: 0, y: 0 },
  width: 1,
  dashed: false,
  startHead: 0,
  endHead: 1,
  route: ROUTE_STRAIGHT,
  bends: [],
  text: '',
  textSize: 1,
  labelAt: 0.5,
  color: 0,
  groups: [],
});

// A Tree going down, gap 16, padding 16
const TREE = packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_TREE, gap: 0, padding: 2 });

// A page of bricks and arrows by key
function world(
  bricks: Record<string, BrickFields>,
  arrows: Record<string, PageArrow> = {},
): LayoutWorld {
  return {
    fieldsOf: (key) => bricks[key],
    meeting: (rect) =>
      Object.entries(bricks)
        .filter(
          ([, b]) =>
            b.x <= rect.maxX &&
            b.x + b.width >= rect.minX &&
            b.y <= rect.maxY &&
            b.y + b.height >= rect.minY,
        )
        .map(([key]) => ({ key })),
    anyLayoutFrame: () => Object.values(bricks).some((b) => (b.layout ?? 0) !== 0),
    layoutFrames: () =>
      Object.entries(bricks)
        .filter(([, b]) => (b.layout ?? 0) !== 0)
        .map(([key]) => key),
    arrowsOf: (key) =>
      Object.entries(arrows)
        .filter(([, a]) => a.start.brick === key || a.end.brick === key)
        .map(([arrowKey]) => arrowKey),
    arrowOf: (key) => arrows[key],
  };
}

// The frame and the bricks scattered in it
const FRAME = brick({ shape: SHAPE_FRAME, width: 600, height: 400, order: 1 });
const ROOT = brick({ x: 300, y: 300, text: 'Root' });
const LEFT = brick({ x: 20, y: 30, text: 'Left' });

// A root and two children scattered in a frame, an arrow from the root to each
function scattered(): { bricks: Record<string, BrickFields>; arrows: Record<string, PageArrow> } {
  return {
    bricks: {
      '#1': FRAME,
      '#2': ROOT,
      '#3': LEFT,
      '#4': brick({ x: 400, y: 20, text: 'Right' }),
    },
    arrows: { 'a#1': arrow('#2', '#3'), 'a#2': arrow('#2', '#4') },
  };
}

// The fields a batch sets on a brick or an arrow, merged in order
function after(changes: EditChange[], id: number | string): Record<string, unknown> {
  return changes
    .filter((change) => change.op === 'update' && change.id === id)
    .reduce<Record<string, unknown>>(
      (fields, change) => ({ ...fields, ...(change as { fields: object }).fields }),
      {},
    );
}

describe('graph layouts', () => {
  it('arranges a frame set to Tree from its links, and sets their sides and routes', () => {
    const { bricks, arrows } = scattered();
    const changes = new Layouts().expand(
      [{ op: 'update', id: 1, fields: { layout: TREE } }],
      world(bricks, arrows),
    );

    // The root at the top, over its children a level (40 + 24) below, the frame fitted
    expect(after(changes, 2)).toMatchObject({ y: 16 });
    // In reading order: Right (y 20) before Left (y 30)
    expect(after(changes, 4)).toMatchObject({ x: 16, y: 80 });
    expect(after(changes, 3)).toMatchObject({ x: 132, y: 80 });
    expect(after(changes, 2)['x']).toBe(74);
    expect(after(changes, 1)).toMatchObject({ width: 248, height: 136 });
    expect(after(changes, 'a#1')).toMatchObject({
      start: { side: SIDE_S, at: 0.5 },
      end: { side: SIDE_N, at: 0.5 },
      route: ROUTE_ELBOW,
      bends: [],
    });
  });

  it('lays the frame out again when an arrow is drawn between two of its children', () => {
    const { bricks } = scattered();
    bricks['#1'] = { ...FRAME, layout: TREE };
    const changes = new Layouts().expand(
      [{ op: 'create', kind: 'arrow', ref: 'a:new', arrow: arrow('#2', '#3') }],
      world(bricks, {}),
    );

    // #3 under the root, #4 alone in the row under the graph
    expect(after(changes, 3)['y']).toBeGreaterThan(after(changes, 2)['y'] as number);
    expect(after(changes, 'a:new')).toMatchObject({ route: ROUTE_ELBOW });
  });

  it('links a child known by its reference to an arrow naming it by its id', () => {
    const { bricks, arrows } = scattered();
    // The root created on the page: the live layer names it 'root', the arrows '#2'
    const { '#2': root, ...others } = bricks;
    const named = { ...others, root: root ?? ROOT };
    const base = world(named, arrows);
    const changes = new Layouts().expand([{ op: 'update', id: 1, fields: { layout: TREE } }], {
      ...base,
      arrowsOf: (key) => base.arrowsOf?.(key === 'root' ? '#2' : key) ?? [],
      keysOf: (key) => (key === 'root' ? ['root', '#2'] : [key]),
    });

    // Placed as a tree: the root over its two children, none left in a row
    expect(after(changes, 'root')).toMatchObject({ y: 16 });
    expect(after(changes, 3)).toMatchObject({ y: 80 });
    expect(after(changes, 4)).toMatchObject({ y: 80 });
  });

  it('sets the links straight around a centre, and keeps the moved bricks for their glide', () => {
    const { bricks, arrows } = scattered();
    const layouts = new Layouts();
    const changes = layouts.expand(
      [
        {
          op: 'update',
          id: 1,
          fields: { layout: packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_RADIAL }) },
        },
      ],
      world(bricks, arrows),
    );

    // Each link the arrangement changes set straight (one already facing its child keeps its sides)
    const links = changes.filter((change) => change.op === 'update' && 'kind' in change);
    expect(links.length).toBeGreaterThan(0);

    for (const link of links) {
      expect(link).toMatchObject({ fields: { route: ROUTE_STRAIGHT } });
    }

    const glides = layouts.takeGlides();
    expect(glides.get('#3')).toEqual({ x: 20, y: 30 });
    expect(layouts.takeGlides().size).toBe(0);
  });
});

describe('graph layouts, links that skip layers', () => {
  it('gives a link that skips a layer the bends of its lane, and keeps them when arranged again', () => {
    const { bricks } = scattered();
    // Root → Left → Right, and Root → Right past Left
    const links: Record<string, PageArrow> = {
      'a#1': arrow('#2', '#3'),
      'a#2': arrow('#3', '#4'),
      'a#3': arrow('#2', '#4'),
    };
    const layers = packLayout({ ...DEFAULT_LAYOUT, mode: LAYOUT_LAYERS, gap: 0, padding: 2 });
    const changes = new Layouts().expand(
      [{ op: 'update', id: 1, fields: { layout: layers } }],
      world(bricks, links),
    );

    expect(after(changes, 'a#1')).toMatchObject({ route: ROUTE_ELBOW, bends: [] });
    expect(after(changes, 'a#2')).toMatchObject({ route: ROUTE_ELBOW, bends: [] });
    // Down from the root, across to the lane beside Left, down it, back across, down to Right
    const bends = after(changes, 'a#3')['bends'] as number[];
    expect(bends).toHaveLength(8);
    const left = { ...bricks['#3'], ...after(changes, 3) } as BrickFields;
    expect(bends[2]).toBe(left.x + left.width + 16);

    // Arranged again from where it put them: no arrow changes
    const placed: Record<string, BrickFields> = {};

    for (const [key, fields] of Object.entries(bricks)) {
      placed[key] = { ...fields, ...after(changes, Number(key.slice(1))) };
    }

    const kept: Record<string, PageArrow> = {};

    for (const [key, fields] of Object.entries(links)) {
      kept[key] = { ...fields, ...after(changes, key) };
    }

    const again = new Layouts().expand(
      [{ op: 'update', id: 1, fields: { layout: layers } }],
      world(placed, kept),
    );
    expect(again.filter((change) => change.op === 'update' && 'kind' in change)).toEqual([]);
  });
});

describe('BoardEditor and graph layouts', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('draws a child gliding to its place while the queue saves the place', async () => {
    const sent: BoardChange[][] = [];
    const editor = new BoardEditor(
      new LiveLayer(),
      (changes) => {
        sent.push(changes);
        return new Promise(() => undefined);
      },
      { now: () => Date.now(), setTimeout: (run, ms) => setTimeout(run, ms) },
    );
    editor.apply([
      { op: 'create', ref: 'f', brick: FRAME },
      { op: 'create', ref: 'r', brick: ROOT },
      { op: 'create', ref: 'l', brick: LEFT },
      { op: 'create', kind: 'arrow', ref: 'a:x', arrow: arrow('r', 'l') },
    ]);
    editor.apply([{ op: 'update', id: 'f', fields: { layout: TREE } }]);

    // Drawn where it was, then on its way, then at its place
    expect(editor.fieldsOf('l')).toMatchObject({ x: 20, y: 30 });
    editor.glideTo(1000);
    editor.glideTo(1100);
    const halfway = editor.fieldsOf('l');
    expect(halfway?.y).toBeGreaterThan(30);
    expect(halfway?.y).toBeLessThan(80);

    await vi.advanceTimersByTimeAsync(SEND_EVERY_MS);
    const saved = sent.flat().find((change) => change.op === 'create' && change.ref === 'l');
    expect(saved).toMatchObject({ brick: { y: 80 } });

    expect(editor.glideTo(1200)).toBe(false);
    expect(editor.fieldsOf('l')).toMatchObject({ y: 80 });
  });
});
