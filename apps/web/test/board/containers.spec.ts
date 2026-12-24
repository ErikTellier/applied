// The frame each brick is in, worked out at a gesture's end (docs/specs/layouts-without-limits.md,
// step 2, items 7 and 9): dropped in, drawn around, dragged out, resized, and every child over its
// frame.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { DEFAULT_LAYOUT, packLayout } from '@applied/contracts/layout';
import { contentsIn, settled } from '../../src/board/containers.js';
import { pageWorld } from './frames-page.js';

const COLUMN = packLayout(DEFAULT_LAYOUT);

const brick = (changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 100,
  height: 50,
  fill: 0,
  border: 0,
  dashed: false,
  text: '',
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 100,
  groups: [],
  angle: 0,
  ...changes,
});

const frame = (changes: Partial<BrickFields> = {}): BrickFields =>
  brick({ shape: SHAPE_FRAME, width: 800, height: 600, order: 50, ...changes });

// What a step gives the bricks it changed, by id: `before` their fields before it (null: made)
function settle(
  bricks: Record<string, BrickFields>,
  before: Record<string, Partial<BrickFields> | null>,
  released: string[] = [],
): Record<string, Partial<BrickFields>> {
  const entries = Object.entries(before).map(([key, was]) => {
    const now = bricks[key];
    return { key, before: was === null || !now ? null : { ...now, ...was } };
  });

  return Object.fromEntries(
    settled(entries, new Set(released), pageWorld(bricks)).flatMap((change) =>
      change.op === 'update' && !('kind' in change)
        ? [[`#${String(change.id)}`, change.fields]]
        : [],
    ),
  );
}

describe('settled', () => {
  it('puts a brick made or dropped in the innermost frame holding it wholly', () => {
    const bricks = {
      '#1': frame(),
      '#2': frame({ x: 100, y: 100, width: 300, height: 300, order: 60, parent: 1 }),
      '#3': brick({ x: 120, y: 120 }),
    };

    expect(settle(bricks, { '#3': null })).toEqual({ '#3': { parent: 2 } });
    expect(settle(bricks, { '#3': { x: 2_000 } })).toEqual({ '#3': { parent: 2 } });
  });

  it('keeps a child in its frame while it touches it, and lets it go once outside', () => {
    const at = (x: number) => ({ '#1': frame(), '#2': brick({ x, y: 100, parent: 1 }) });

    expect(settle(at(750), { '#2': { x: 100 } })).toEqual({});
    expect(settle(at(900), { '#2': { x: 100 } })).toEqual({ '#2': { parent: null } });
    // A free brick half over a frame is not taken
    expect(
      settle({ '#1': frame(), '#2': brick({ x: 750, y: 100 }) }, { '#2': { x: 2_000 } }),
    ).toEqual({});
  });

  it('holds a table in a group by its middle, joined or left where most of it is', () => {
    const at = (x: number, parent?: number) => ({
      '#1': frame({ definition: '{"kind":"group"}' }),
      '#2': brick({ x, y: 100, ...(parent === undefined ? {} : { parent }) }),
    });

    expect(settle(at(740), { '#2': { x: 2_000 } })).toEqual({ '#2': { parent: 1 } });
    expect(settle(at(740, 1), { '#2': { x: 100 } })).toEqual({});
    expect(settle(at(760, 1), { '#2': { x: 100 } })).toEqual({ '#2': { parent: null } });
  });

  it('takes a brick released from a layout out of it, though it touches it, or puts it back', () => {
    const at = (x: number) => ({
      '#1': frame({ layout: COLUMN }),
      '#2': brick({ x, y: 100, parent: 1 }),
    });

    expect(settle(at(750), { '#2': { x: 100 } }, ['#2'])).toEqual({ '#2': { parent: null } });
    expect(settle(at(300), { '#2': { x: 100 } }, ['#2'])).toEqual({ '#2': { parent: 1 } });
  });

  it('leaves what moves with its frame, and what is only resized, in it', () => {
    const bricks = {
      '#1': frame({ x: 5_000 }),
      '#2': brick({ x: 5_900, y: 100, parent: 1 }),
      '#3': brick({ x: 5_100, y: 100, width: 2_000, parent: 1 }),
    };

    expect(settle(bricks, { '#1': { x: 0 }, '#2': { x: 900 } })).toEqual({});
    expect(settle(bricks, { '#3': { width: 100 } })).toEqual({});
  });

  it('draws a frame around bricks just under the lowest of them, and takes them in', () => {
    const bricks = {
      '#1': brick({ x: 100, y: 100, order: 100 }),
      '#2': brick({ x: 300, y: 100, order: 90 }),
      '#3': brick({ x: 780, y: 100, order: 20 }),
      '#4': frame({ order: 200 }),
    };

    expect(settle(bricks, { '#4': null })).toEqual({
      '#1': { parent: 4 },
      '#2': { parent: 4 },
      '#4': { order: 89 },
    });
  });

  it('raises a frame with its contents when no order is left under them', () => {
    const bricks = {
      '#1': brick({ x: 100, y: 100, order: 0 }),
      '#4': frame({ order: 200 }),
    };

    expect(settle(bricks, { '#4': null })).toEqual({
      '#4': { order: 202 },
      '#1': { parent: 4, order: 204 },
    });
  });

  it('takes the free bricks a frame made larger covers, and lets none go when made smaller', () => {
    const bricks = { '#1': frame(), '#2': brick({ x: 600, y: 100 }) };

    expect(settle(bricks, { '#1': { width: 400 } })).toEqual({ '#2': { parent: 1 } });
    const smaller = { '#1': frame({ width: 300 }), '#2': brick({ x: 600, y: 100, parent: 1 }) };
    expect(settle(smaller, { '#1': { width: 800 } })).toEqual({});
  });

  it('leaves a layout’s rows alone under an absolute frame drawn over them', () => {
    const bricks = {
      '#1': frame({ layout: COLUMN }),
      '#2': brick({ x: 16, y: 16, parent: 1 }),
      '#3': frame({ width: 400, height: 300, order: 200, parent: 1, absolute: true }),
    };

    expect(settle(bricks, { '#3': { width: 200 } })).toEqual({});
  });

  it('raises a brick dropped in a frame that lies over it, with what it holds', () => {
    const bricks = {
      '#1': frame({ order: 500 }),
      '#2': frame({ x: 100, y: 100, width: 300, height: 300, order: 60 }),
      '#3': brick({ x: 120, y: 120, order: 70, parent: 2 }),
    };

    expect(settle(bricks, { '#2': { x: 2_000 }, '#3': { x: 2_020 } })).toEqual({
      '#2': { parent: 1, order: 502 },
      '#3': { order: 504 },
    });
  });

  it('makes a brick absolute no more once it is in another frame', () => {
    const bricks = {
      '#1': frame({ layout: COLUMN }),
      '#2': frame({ x: 1_000 }),
      '#3': brick({ x: 1_100, y: 100, parent: 1, absolute: true }),
    };

    expect(settle(bricks, { '#3': { x: 100 } })).toEqual({ '#3': { parent: 2, absolute: false } });
  });

  it('never puts a frame in one it holds', () => {
    const bricks = {
      '#1': frame({ width: 200, height: 200, order: 50 }),
      '#2': frame({ x: -50, y: -50, order: 60, parent: 1 }),
    };

    expect(settle(bricks, { '#1': { x: 10 } })).toEqual({});
  });
});

describe('contentsIn', () => {
  it('gives what the frames hold at any depth, wherever it lies', () => {
    const world = pageWorld({
      '#1': frame(),
      '#2': frame({ parent: 1 }),
      '#3': brick({ x: 9_000, parent: 2 }),
      '#4': brick(),
    });

    expect(contentsIn(['#1'], world).sort()).toEqual(['#2', '#3']);
  });
});
