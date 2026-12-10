// The insides' geometry (docs/specs/insides.md): a frame's inside is a far region of the same
// plane; these tests hold the mapping between the two, the camera moving into and out of an
// inside as it zooms, the drawing passes a view asks for, and where a brick may lie in a level.
import { INSIDE_PAD, INSIDE_SIDE, insideOrigin, MAX_BRICK_SIDE } from '@applied/contracts/brick';
import { BOARD_EXTENT } from '@applied/contracts/change';
import {
  extentAt,
  fitInside,
  INSIDE_OPEN_HI,
  INSIDE_OPEN_LO,
  insideFade,
  InsideTable,
  pathTo,
  planPasses,
  reanchor,
  spaceOf,
  toInside,
  toOutside,
  viewInside,
  viewOutside,
  type InsideFrame,
} from '../../src/board/insides.js';

const VIEWPORT = { width: 1000, height: 800 };

// A frame on the board, at (0, 0), 400 × 300, its inside 1 shown at a quarter
const OUTER: InsideFrame = {
  key: 'b1',
  inside: 1,
  scale: 0.25,
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  title: 'Outer',
  fill: 0,
};

// A frame in inside 1, its inside 2 shown at a tenth
const inner = (): InsideFrame => {
  const origin = insideOrigin(1);
  return {
    key: 'b2',
    inside: 2,
    scale: 0.1,
    x: origin.x + 200,
    y: origin.y + 100,
    width: 300,
    height: 200,
    title: 'Inner',
    fill: 0,
  };
};

function table(frames: InsideFrame[] = [OUTER, inner()]): InsideTable {
  const built = new InsideTable();
  built.rebuild(frames);
  return built;
}

describe('InsideTable', () => {
  it('knows each frame by its inside and under the level holding it', () => {
    const insides = table();

    expect(insides.get(1)?.parent).toBe(0);
    expect(insides.get(2)?.parent).toBe(1);
    expect(insides.within(0).map((entry) => entry.id)).toEqual([1]);
    expect(insides.within(1).map((entry) => entry.id)).toEqual([2]);
    expect(pathTo(2, insides).map((entry) => entry.title)).toEqual(['Outer', 'Inner']);
    expect(pathTo(0, insides)).toEqual([]);
  });

  it('keeps the first of two frames claiming one inside', () => {
    const insides = table([OUTER, { ...OUTER, key: 'b9', title: 'Copy' }]);

    expect(insides.size).toBe(1);
    expect(insides.get(1)?.key).toBe('b1');
  });
});

describe('the mapping', () => {
  it('maps a frame point into its inside and back', () => {
    const entry = table().get(1);

    if (!entry) {
      throw new Error('no entry');
    }

    const origin = insideOrigin(1);
    expect(toInside(entry, { x: 0, y: 0 })).toEqual(origin);
    expect(toInside(entry, { x: 100, y: 50 })).toEqual({ x: origin.x + 400, y: origin.y + 200 });
    expect(toOutside(entry, toInside(entry, { x: 37, y: 81 }))).toEqual({ x: 37, y: 81 });
  });

  it('keeps the picture when a view changes level', () => {
    const entry = table().get(1);

    if (!entry) {
      throw new Error('no entry');
    }

    const view = { centerX: 120, centerY: 90, scale: 8 };
    const inside = viewInside(view, entry);

    expect(spaceOf(inside)).toBe(1);
    expect(inside.scale).toBe(2);
    const back = viewOutside(inside, entry);
    expect(back.centerX).toBeCloseTo(120);
    expect(back.centerY).toBeCloseTo(90);
    expect(back.scale).toBe(8);
  });

  it('fits a frame whole in its inside', () => {
    const entry = table().get(1);

    if (!entry) {
      throw new Error('no entry');
    }

    const view = fitInside(entry, VIEWPORT, 0);
    // The inside is 1 600 × 1 200: its width fills 1 000 pixels before its height fills 800
    expect(view.scale).toBeCloseTo(1000 / 1600);
    expect(view.centerX).toBe(insideOrigin(1).x + 800);
  });
});

describe('reanchor', () => {
  it('enters a frame zoomed through, and leaves it zoomed out', () => {
    const insides = table();
    // The frame 400 × 4 = 1 600 pixels wide: more than 1.5 screens
    const zoomed = reanchor({ centerX: 200, centerY: 150, scale: 4 }, VIEWPORT, insides);

    expect(spaceOf(zoomed)).toBe(1);
    expect(zoomed.scale).toBe(1);

    // Its inside 1 600 units wide at 0.2: 320 pixels, under 0.4 of the screen
    const out = reanchor({ ...zoomed, scale: 0.2 }, VIEWPORT, insides);
    expect(spaceOf(out)).toBe(0);
    expect(out.scale).toBeCloseTo(0.8);
  });

  it('stays on the board beside a frame, however large it is', () => {
    const view = { centerX: -500, centerY: 150, scale: 40 };

    expect(reanchor(view, VIEWPORT, table())).toEqual(view);
  });

  it('crosses several levels in one step', () => {
    const insides = table();
    const target = inner();
    // A point of the inner frame, seen from the board: zoomed far enough to pass both
    const entry = insides.get(1);

    if (!entry) {
      throw new Error('no entry');
    }

    const at = toOutside(entry, { x: target.x + 150, y: target.y + 100 });
    const deep = reanchor({ centerX: at.x, centerY: at.y, scale: 400 }, VIEWPORT, insides);

    expect(spaceOf(deep)).toBe(2);
  });
});

describe('planPasses', () => {
  it('draws the view alone when no frame shows an inside', () => {
    const plan = planPasses({ centerX: 5000, centerY: 5000, scale: 1 }, VIEWPORT, table());

    expect(plan.passes).toHaveLength(1);
    expect(plan.passes[0]?.main).toBe(true);
  });

  it('draws a compact frame large enough, cut to its box, after the view', () => {
    // The frame 400 × 1.5 = 600 pixels wide: past INSIDE_OPEN_HI
    const plan = planPasses({ centerX: 200, centerY: 150, scale: 1.5 }, VIEWPORT, table());

    expect(plan.passes.map((pass) => pass.space)).toEqual([0, 1]);
    expect(plan.passes[1]?.clip).toEqual({ x: 200, y: 175, width: 600, height: 450 });
    expect(plan.passes[1]?.fade).toBe(1);
    // The frame in it, 112 pixels wide, too small to show its own: marked over that pass
    expect(plan.marks.map((mark) => [mark.entry.id, mark.after, mark.fade])).toEqual([[2, 1, 0]]);
  });

  it('marks a frame too small to show its inside', () => {
    const plan = planPasses({ centerX: 200, centerY: 150, scale: 0.25 }, VIEWPORT, table());

    expect(plan.passes).toHaveLength(1);
    expect(plan.marks).toHaveLength(1);
    expect(plan.marks[0]?.fade).toBe(0);
  });

  it('draws the level around an inside the view is in, first', () => {
    const entry = table().get(1);

    if (!entry) {
      throw new Error('no entry');
    }

    const view = viewInside({ centerX: 200, centerY: 150, scale: 4 }, entry);
    const plan = planPasses(view, VIEWPORT, table());

    expect(plan.passes[0]?.space).toBe(0);
    expect(plan.passes[0]?.main).toBe(false);
    expect(plan.passes.find((pass) => pass.main)?.space).toBe(1);
    expect(plan.passes.find((pass) => pass.main)?.clip).toBeDefined();
  });
});

describe('insideFade', () => {
  it('eases from nothing to whole between its two widths', () => {
    expect(insideFade(INSIDE_OPEN_LO - 1)).toBe(0);
    expect(insideFade((INSIDE_OPEN_LO + INSIDE_OPEN_HI) / 2)).toBeCloseTo(0.5);
    expect(insideFade(INSIDE_OPEN_HI + 1)).toBe(1);
  });
});

describe('extentAt', () => {
  it('keeps a brick on the board, or in the region of its inside', () => {
    expect(extentAt(0, 0)).toEqual({
      minX: -BOARD_EXTENT,
      minY: -BOARD_EXTENT,
      maxX: BOARD_EXTENT - MAX_BRICK_SIDE,
      maxY: BOARD_EXTENT - MAX_BRICK_SIDE,
    });
    const origin = insideOrigin(3);
    const extent = extentAt(origin.x, origin.y);
    expect(extent.minX).toBe(origin.x - INSIDE_PAD);
    expect(extent.maxX).toBe(origin.x - INSIDE_PAD + INSIDE_SIDE - MAX_BRICK_SIDE);
  });
});
