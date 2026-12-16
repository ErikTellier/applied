// A brick's look (docs/specs/shape-settings.md): its packing and checks, and the outline of a
// rectangle with corners, a slant and points: what it holds, and where an arrow's end meets it.
import {
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '../src/board.brick.js';
import {
  anchorOn,
  CORNERS_PILL,
  CORNERS_SQUARE,
  DEFAULT_LOOK,
  hasOutline,
  holdsLook,
  isLook,
  lookDistance,
  lookRule,
  MAX_LOOK,
  opacityOf,
  outline,
  packLook,
  unpackLook,
  type Look,
} from '../src/board.look.js';
import * as looks from '../src/board.look.js';

const look = (fields: Partial<Look>): number => packLook({ ...DEFAULT_LOOK, ...fields });
const box = { x: 100, y: 200, width: 200, height: 100 };

describe('the packed look', () => {
  it('reads back what it packs, and holds every look in 9 bits', () => {
    for (let corners = 0; corners < 4; corners += 1) {
      for (let slant = 0; slant < 5; slant += 1) {
        for (let points = 0; points < 4; points += 1) {
          for (let opacity = 0; opacity < 4; opacity += 1) {
            const fields = { corners, slant, points, opacity };
            const packed = packLook(fields);
            expect(unpackLook(packed)).toEqual(fields);
            expect(isLook(packed)).toBe(true);
            expect(packed).toBeLessThanOrEqual(MAX_LOOK);
          }
        }
      }
    }
  });

  it('refuses a slant out of range, a value past 9 bits and what is not an integer', () => {
    expect(isLook(5 << 2)).toBe(false);
    expect(isLook(MAX_LOOK + 1)).toBe(false);
    expect(isLook(1.5)).toBe(false);
    expect(isLook(-1)).toBe(false);
  });

  it("rounds a frame's corners, square unless its look says otherwise", () => {
    const frame = (radius: number): number =>
      looks.packFreeLook({ radius: looks.frameRadius(radius), slant: 0, points: 0, opacity: 100 });

    // Today's frames, without a look, stay square
    expect(frame(0)).toBe(0);
    expect(looks.drawnLook(SHAPE_FRAME, 0)).toBe(undefined);

    for (const radius of [8, 12, 63, 64]) {
      const look = frame(radius);
      expect(isLook(look) && lookRule(SHAPE_FRAME, look) === undefined).toBe(true);
      const drawn = looks.drawnLook(SHAPE_FRAME, look);
      expect(drawn === undefined ? undefined : looks.freeLookOf(drawn).radius).toBe(radius);
    }

    expect(lookRule(SHAPE_FRAME, look({ slant: 1 }))).toBeDefined();
    expect(lookRule(SHAPE_FRAME, look({ opacity: 2 }))).toBe(undefined);
    // A rectangle's is its own, and the others have none
    expect(looks.drawnLook(SHAPE_RECTANGLE, look({ slant: 1 }))).toBe(look({ slant: 1 }));
    expect(looks.drawnLook(SHAPE_ELLIPSE, look({ slant: 1 }))).toBe(undefined);
  });

  it('keeps corners, a slant and points to rectangles, and an opacity to filled shapes', () => {
    expect(lookRule(SHAPE_RECTANGLE, look({ corners: CORNERS_PILL, slant: 1, points: 2 }))).toBe(
      undefined,
    );
    expect(lookRule(SHAPE_ELLIPSE, look({ corners: CORNERS_PILL }))).toBeDefined();
    expect(lookRule(SHAPE_ELLIPSE, look({ opacity: 2 }))).toBe(undefined);
    expect(lookRule(SHAPE_DIAMOND, look({ opacity: 3 }))).toBe(undefined);
    expect(lookRule(SHAPE_TEXT, look({ opacity: 1 }))).toBeDefined();
    expect(hasOutline(look({ opacity: 2 }))).toBe(false);
    expect(hasOutline(look({ slant: 1 }))).toBe(true);
    expect(opacityOf(look({ opacity: 2 }))).toBe(0.5);
  });
});

describe('free looks', () => {
  it('packs preset values as before, and any other in 32 bits', () => {
    // Presets: the packing of before, so a look set from them is stored as it was
    expect(looks.packFreeLook({ radius: 8, slant: 0, points: 0, opacity: 100 })).toBe(0);
    expect(looks.packFreeLook({ radius: 64, slant: 15, points: 0, opacity: 50 })).toBe(
      looks.packLook({ corners: looks.CORNERS_PILL, slant: 1, points: 0, opacity: 2 }),
    );

    // Any other value: a free look, read back as given, its values held to their ranges
    const free = looks.packFreeLook({ radius: 12, slant: -10, points: 20, opacity: 60 });
    expect(free).toBeGreaterThanOrEqual(looks.FREE_LOOK);
    expect(looks.isLook(free)).toBe(true);
    expect(looks.freeLookOf(free)).toEqual({ radius: 12, slant: -10, points: 20, opacity: 60 });
    expect(looks.lookValues(free)).toEqual({ radius: 12, slant: -0.1, points: 0.2, opacity: 0.6 });
    expect(
      looks.freeLookOf(looks.packFreeLook({ radius: 99, slant: -70, points: 80, opacity: 140 })),
    ).toEqual({ radius: 64, slant: -40, points: 50, opacity: 100 });

    // The rules: an outline on a rectangle alone, an opacity on a body
    expect(looks.hasOutline(free)).toBe(true);
    expect(looks.lookRule(SHAPE_ELLIPSE, free)).toBeDefined();
    const seen = looks.packFreeLook({ radius: 8, slant: 0, points: 0, opacity: 33 });
    expect(looks.hasOutline(seen)).toBe(false);
    expect(looks.opacityOf(seen)).toBe(0.33);
    expect(looks.lookRule(SHAPE_ELLIPSE, seen)).toBeUndefined();
    expect(looks.lookRule(SHAPE_TEXT, seen)).toBeDefined();

    // A value out of its range, or a figure not built yet, is no look
    expect(looks.isLook((looks.FREE_LOOK | 65) >>> 0)).toBe(false);
    expect(looks.isLook((looks.FREE_LOOK | ((looks.MAX_FIGURE + 1) << 27)) >>> 0)).toBe(false);
    expect(looks.isLook((looks.FREE_LOOK | (101 << 20)) >>> 0)).toBe(false);
  });
});

describe('figures (docs/specs/more-shapes.md)', () => {
  const triangle = looks.packFreeLook({
    radius: 8,
    slant: 0,
    points: 0,
    opacity: 100,
    figure: looks.FIGURE_TRIANGLE,
  });

  it('holds a figure in a free look, always, and reads it back', () => {
    expect(triangle >>> 31).toBe(1);
    expect(looks.isLook(triangle)).toBe(true);
    expect(looks.figureOf(triangle)).toBe(looks.FIGURE_TRIANGLE);
    expect(looks.freeLookOf(triangle)).toEqual({
      radius: 8,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: looks.FIGURE_TRIANGLE,
    });
    expect(looks.hasOutline(triangle)).toBe(true);
    expect(looks.figureOf(0)).toBe(looks.FIGURE_NONE);
    expect(looks.lookRule(SHAPE_ELLIPSE, triangle)).toBeDefined();
  });

  it('draws a triangle from the top middle to the bottom corners, its slant and points unused', () => {
    const slanted = looks.packFreeLook({
      radius: 0,
      slant: 30,
      points: 40,
      opacity: 100,
      figure: looks.FIGURE_TRIANGLE,
    });
    expect(outline(box, slanted).points).toEqual([
      { x: 200, y: 200 },
      { x: 300, y: 300 },
      { x: 100, y: 300 },
    ]);
    // Inside on its base, outside beside its apex
    expect(looks.holdsLook(box, triangle, { x: 200, y: 290 })).toBe(true);
    expect(looks.holdsLook(box, triangle, { x: 110, y: 210 })).toBe(false);
  });

  it('draws a star of ten vertices fitted to its box, a point up, hollow between its points', () => {
    const star = looks.packFreeLook({
      radius: 0,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: looks.FIGURE_STAR,
    });
    const { points } = outline(box, star);

    expect(points).toHaveLength(10);
    expect(points[0]?.x).toBeCloseTo(200, 9);
    expect(points[0]?.y).toBeCloseTo(200, 9);
    expect(Math.min(...points.map((p) => p.x))).toBeCloseTo(100, 9);
    expect(Math.max(...points.map((p) => p.y))).toBeCloseTo(300, 9);
    // Its centre inside; between its two lower points, and beside its top one, outside
    expect(looks.holdsLook(box, star, { x: 200, y: 250 })).toBe(true);
    expect(looks.holdsLook(box, star, { x: 200, y: 298 })).toBe(false);
    expect(looks.holdsLook(box, star, { x: 150, y: 215 })).toBe(false);
    // Its corners rounded by at most a quarter of its shorter side
    const pill = looks.packFreeLook({
      radius: looks.PILL_RADIUS,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: looks.FIGURE_STAR,
    });
    expect(outline(box, pill).radius).toBe(25);
    // Its text under its inner pentagon's top edge
    const text = looks.figureTextBox(box, star);
    expect(looks.holdsLook(box, star, { x: text.x, y: text.y })).toBe(true);
    expect(looks.holdsLook(box, star, { x: text.x + text.width, y: text.y + text.height })).toBe(
      true,
    );
  });

  it('draws a cross of arms a third of its box, its outer corners rounded, its arms kept', () => {
    const cross = looks.packFreeLook({
      radius: 8,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: looks.FIGURE_CROSS,
    });
    const shape = outline(box, cross);

    expect(shape.points).toHaveLength(12);
    expect(shape.points[0]).toEqual({ x: 100 + 200 / 3, y: 200 });
    // Its middle and its arms' ends inside, its box's corners outside
    expect(looks.holdsLook(box, cross, { x: 200, y: 250 })).toBe(true);
    expect(looks.holdsLook(box, cross, { x: 102, y: 250 })).toBe(true);
    expect(looks.holdsLook(box, cross, { x: 200, y: 202 })).toBe(true);
    expect(looks.holdsLook(box, cross, { x: 120, y: 215 })).toBe(false);
    // An inner corner sharp: just inside it is inside
    expect(looks.lookDistance(box, cross, { x: 100 + 200 / 3, y: 200 + 100 / 3 })).toBeCloseTo(
      0,
      9,
    );
    // Its radius held to a sixth of its shorter side
    const pill = looks.packFreeLook({
      radius: looks.PILL_RADIUS,
      slant: 0,
      points: 0,
      opacity: 100,
      figure: looks.FIGURE_CROSS,
    });
    expect(outline(box, pill).radius).toBeCloseTo(100 / 6, 9);
    // Its text in its bar across
    expect(looks.figureTextBox(box, cross)).toEqual({
      x: 100,
      y: 200 + 100 / 3,
      width: 200,
      height: 100 / 3,
    });
  });

  it('draws the polygon figures, each inside its box, its text inside it', () => {
    const of = (figure: number, radius = 8): number =>
      looks.packFreeLook({ radius, slant: 0, points: 0, opacity: 100, figure });
    const counts: [number, number][] = [
      [looks.FIGURE_ARROW, 7],
      [looks.FIGURE_CALLOUT, 7],
      [looks.FIGURE_DOCUMENT, 27],
      [looks.FIGURE_CYLINDER, 34],
      [looks.FIGURE_CLOUD, 48],
    ];

    for (const [figure, count] of counts) {
      const shape = outline(box, of(figure));
      expect(shape.points).toHaveLength(count);
      // Within its box, its middle inside, beyond its right side outside
      for (const point of shape.points) {
        expect(point.x).toBeGreaterThanOrEqual(100 - 1e-9);
        expect(point.x).toBeLessThanOrEqual(300 + 1e-9);
        expect(point.y).toBeGreaterThanOrEqual(200 - 1e-9);
        expect(point.y).toBeLessThanOrEqual(300 + 1e-9);
      }
      expect(looks.holdsLook(box, of(figure), { x: 180, y: 250 })).toBe(true);
      expect(looks.holdsLook(box, of(figure), { x: 303, y: 250 })).toBe(false);
      // Its text box's corners inside it
      const text = looks.figureTextBox(box, of(figure));
      for (const corner of [
        { x: text.x + 1, y: text.y + 1 },
        { x: text.x + text.width - 1, y: text.y + text.height - 1 },
      ]) {
        expect(looks.holdsLook(box, of(figure, 0), corner)).toBe(true);
      }
    }

    // The arrow's head and the callout's tail are theirs; the corners beside them are not
    expect(looks.holdsLook(box, of(looks.FIGURE_ARROW, 0), { x: 296, y: 250 })).toBe(true);
    expect(looks.holdsLook(box, of(looks.FIGURE_ARROW, 0), { x: 296, y: 205 })).toBe(false);
    expect(looks.holdsLook(box, of(looks.FIGURE_CALLOUT, 0), { x: 134, y: 297 })).toBe(true);
    expect(looks.holdsLook(box, of(looks.FIGURE_CALLOUT, 0), { x: 280, y: 297 })).toBe(false);
    // The radius rounds the arrow and the callout, not the curved ones
    expect(outline(box, of(looks.FIGURE_CALLOUT)).radius).toBe(8);
    expect(outline(box, of(looks.FIGURE_CLOUD)).radius).toBe(0);
    expect(looks.figureRounds(looks.FIGURE_CALLOUT)).toBe(true);
    expect(looks.figureRounds(looks.FIGURE_DOCUMENT)).toBe(false);
  });

  it('lays its text on its base, half its width and height', () => {
    expect(looks.figureTextBox(box, triangle)).toEqual({ x: 150, y: 250, width: 100, height: 50 });
    expect(looks.figureTextBox(box, 0)).toEqual(box);
  });
});

describe('outline', () => {
  it('keeps a plain rectangle in its box, its corners at 8', () => {
    const shape = outline(box, 0);
    expect(shape.points).toEqual([
      { x: 100, y: 200 },
      { x: 300, y: 200 },
      { x: 300, y: 300 },
      { x: 100, y: 300 },
    ]);
    expect(shape.radius).toBe(8);
    expect(holdsLook(box, 0, { x: 101, y: 201 })).toBe(false);
    expect(holdsLook(box, look({ corners: CORNERS_SQUARE }), { x: 101, y: 201 })).toBe(true);
  });

  it('rounds a pill by half its height', () => {
    const pill = look({ corners: CORNERS_PILL });
    expect(outline(box, pill).radius).toBe(50);
    expect(holdsLook(box, pill, { x: 110, y: 210 })).toBe(false);
    expect(holdsLook(box, pill, { x: 101, y: 250 })).toBe(true);
    expect(lookDistance(box, pill, { x: 200, y: 250 })).toBeCloseTo(-50);
  });

  it("keeps both ends of a pill's segment, whatever its width and slant", () => {
    // The radius at the inradius shrinks the polygon to a segment, whose ends rounding once lost
    for (let width = 60; width <= 400; width += 1) {
      const pillBox = { x: -150.5, y: -60, width, height: 56 };
      const ends = outline(pillBox, look({ corners: CORNERS_PILL })).inner.map((p) => p.x);
      expect(Math.min(...ends)).toBeCloseTo(-150.5 + 28, 9);
      expect(Math.max(...ends)).toBeCloseTo(-150.5 + width - 28, 9);

      // Slanted, its centre is still a radius deep inside it
      for (const slant of [1, 2, 3, 4]) {
        const slanted = look({ corners: CORNERS_PILL, slant });
        const { radius } = outline(pillBox, slanted);
        const centre = { x: -150.5 + width / 2, y: -32 };
        expect(lookDistance(pillBox, slanted, centre)).toBeCloseTo(-radius, 6);
      }
    }
  });

  it('slants the top right by 15 % of the height and the bottom left, both ways', () => {
    const right = outline(box, look({ slant: 1, corners: CORNERS_SQUARE })).points;
    expect(right[0]).toEqual({ x: 115, y: 200 });
    expect(right[3]).toEqual({ x: 100, y: 300 });
    expect(right[2]).toEqual({ x: 285, y: 300 });
    const left = outline(box, look({ slant: 3, corners: CORNERS_SQUARE })).points;
    expect(left[0]).toEqual({ x: 100, y: 200 });
    expect(left[3]).toEqual({ x: 115, y: 300 });
    // Beside the slant: out of a parallelogram leaning right, in one leaning left
    expect(holdsLook(box, look({ slant: 1 }), { x: 104, y: 210 })).toBe(false);
    expect(holdsLook(box, look({ slant: 3, corners: CORNERS_SQUARE }), { x: 104, y: 210 })).toBe(
      true,
    );
  });

  it('points a hexagon 25 % of its height deep, and takes a slant with it', () => {
    const hexagon = outline(box, look({ points: 2, corners: CORNERS_SQUARE })).points;
    expect(hexagon).toHaveLength(6);
    expect(hexagon[5]).toEqual({ x: 100, y: 250 });
    expect(hexagon[0]).toEqual({ x: 125, y: 200 });
    const both = outline(box, look({ points: 2, slant: 2 }));
    expect(both.points).toHaveLength(6);
    expect(both.inner).toHaveLength(6);
  });

  it('holds a dot of 8 units round', () => {
    const dot = { x: 0, y: 0, width: 8, height: 8 };
    const pill = look({ corners: CORNERS_PILL });
    expect(outline(dot, pill).radius).toBe(4);
    expect(holdsLook(dot, pill, { x: 4, y: 4 })).toBe(true);
    expect(holdsLook(dot, pill, { x: 0.5, y: 0.5 })).toBe(false);
  });

  it('keeps a hexagon whose top is all point', () => {
    const narrow = { x: 0, y: 0, width: 60, height: 100 };
    const shape = outline(narrow, look({ points: 3 }));
    expect(shape.inner).toHaveLength(6);
    expect(holdsLook(narrow, look({ points: 3 }), { x: 30, y: 50 })).toBe(true);
  });
});

describe('anchorOn', () => {
  it('holds no point far from a slanted pill whose inside is a segment', () => {
    const box = { x: -500.5, y: 30.25, width: 1800, height: 48 };
    const look = packLook({ ...DEFAULT_LOOK, corners: CORNERS_PILL, slant: 1 });

    expect(holdsLook(box, look, { x: -2000, y: 54.25 })).toBe(false);
    expect(lookDistance(box, look, { x: -510.5, y: 54.25 })).toBeGreaterThan(0);
    expect(holdsLook(box, look, { x: 400, y: 54.25 })).toBe(true);
  });

  it('leaves a plain side where it is', () => {
    expect(anchorOn(box, look({ corners: CORNERS_SQUARE }), 3, 0.5)).toEqual({ x: 100, y: 250 });
  });

  it('puts a hexagon’s left anchor on its point, and its top one on its top', () => {
    const hexagon = look({ points: 2, corners: CORNERS_SQUARE });
    const left = anchorOn(box, hexagon, 3, 0.5);
    expect(left.x).toBeCloseTo(100, 3);
    const lower = anchorOn(box, hexagon, 3, 0.75);
    expect(lower.x).toBeCloseTo(112.5, 3);
    expect(anchorOn(box, hexagon, 0, 0.5)).toEqual({ x: 200, y: 200 });
  });

  it('moves a side’s anchor onto a parallelogram’s slant and a pill’s curve', () => {
    const slanted = anchorOn(box, look({ slant: 2, corners: CORNERS_SQUARE }), 3, 0.5);
    expect(slanted.x).toBeCloseTo(115, 3);
    expect(slanted.y).toBe(250);
    const pill = anchorOn(box, look({ corners: CORNERS_PILL }), 3, 0.1);
    expect(pill.x).toBeCloseTo(150 - Math.sqrt(50 * 50 - 40 * 40), 3);
  });
});
