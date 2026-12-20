// The styles' table (docs/specs/inspector-looks.md, Drawing) away from the GPU: one place a distinct
// style, counted, given back with the last brick that has it and grown when it is full; what the
// shaders read there; and which bricks leave the bricks' mesh for their style.
import {
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_ICON,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import { NO_LOOK, packFreeLook } from '@applied/contracts/look';
import { parseStyle } from '@applied/contracts/style-more';
import {
  FILL_LINEAR,
  FILL_PICTURE,
  FILL_TEXELS,
  STYLE_HEAD,
  STYLE_TEXELS,
  STYLES_A_ROW,
  StyleTable,
} from '../../src/board/style-table.js';
import { drawnStyled } from '../../src/board/styled-bricks.js';

const GRADIENT = 'fills:l,90,0,12,100,100,40,50';

// A texel of a style in the table
const texel = (table: StyleTable, place: number, at: number): number[] => {
  const from = (place * STYLE_TEXELS + at) * 4;
  return [...table.data.subarray(from, from + 4)];
};

describe('StyleTable', () => {
  it('holds one place a distinct style, given back with its last brick', () => {
    const table = new StyleTable();
    const first = table.take(GRADIENT);

    expect(table.take('')).toBe(0);
    expect(table.take(undefined)).toBe(0);
    expect(first).toBeGreaterThan(0);
    expect(table.take(GRADIENT)).toBe(first);
    expect(table.size).toBe(1);

    table.give(first);
    expect(table.size).toBe(1);
    table.give(first);
    expect(table.size).toBe(0);
    // Its place is the next style's
    expect(table.take('sides:b')).toBe(first);
  });

  it('writes nothing for a style it holds, and tells the places it wrote', () => {
    const table = new StyleTable();
    const first = table.take(GRADIENT);
    table.clean();
    table.take(GRADIENT);
    expect(table.dirtyFrom).toBeGreaterThanOrEqual(table.dirtyTo);

    const second = table.take('sides:b');
    expect([table.dirtyFrom, table.dirtyTo]).toEqual([second, second + 1]);
    expect(second).not.toBe(first);
  });

  it('grows, keeping what it holds', () => {
    const table = new StyleTable();
    const first = table.take(GRADIENT);
    const before = texel(table, first, STYLE_HEAD);

    for (let radius = 1; radius <= STYLES_A_ROW; radius += 1) {
      table.take(`corners:${String(radius)},0,0,0`);
    }

    expect(table.data.length).toBe(2 * STYLES_A_ROW * STYLE_TEXELS * 4);
    expect(texel(table, first, STYLE_HEAD)).toEqual(before);
  });

  it('says the corners, the sides, the flip and the crop', () => {
    const table = new StyleTable();
    const set = table.take('corners:24,24,0,0 sides:b flip:v crop:250,1000,200');

    expect(texel(table, set, 0)).toEqual([24, 24, 0, 0]);
    expect(texel(table, set, 1)).toEqual([4, 2, 0, 0]);
    expect(texel(table, set, 2)).toEqual([0.25, 1, 2, 1]);
    // None: below zero for the corners, every side
    const none = table.take('opacity:40');
    expect(texel(table, none, 0)).toEqual([-1, -1, -1, -1]);
    expect(texel(table, none, 1)[0]).toBe(15);
  });

  it('lists the fills shown alone, with their stops, and knows a picture among them', () => {
    const table = new StyleTable();
    const place = table.take(`fills:-c,2,50;${GRADIENT.slice(6)};p,60`);

    expect(texel(table, place, 1).slice(2)).toEqual([2, 1]);
    const [kind, angle, stops] = texel(table, place, STYLE_HEAD);
    expect([kind, stops]).toEqual([FILL_LINEAR, 2]);
    expect(angle).toBeCloseTo(Math.PI / 2);
    expect(texel(table, place, STYLE_HEAD + 2)).toEqual([1, 40, 0.5, 0]);
    const picture = texel(table, place, STYLE_HEAD + FILL_TEXELS);
    expect(picture[0]).toBe(FILL_PICTURE);
    expect(picture[1]).toBeCloseTo(0.6);
  });
});

describe('drawnStyled', () => {
  const drawn = (shape: number, style: string, look = NO_LOOK): boolean =>
    drawnStyled(shape, look, parseStyle(style));

  it('takes a brick out of the mesh for what its columns cannot say alone', () => {
    expect(drawn(SHAPE_NOTE, GRADIENT)).toBe(true);
    expect(drawn(SHAPE_RECTANGLE, 'fills:-c,2,50')).toBe(false);
    expect(drawn(SHAPE_FRAME, 'corners:9,0,0,0')).toBe(true);
    expect(drawn(SHAPE_ELLIPSE, 'sides:b')).toBe(false);
    expect(drawn(SHAPE_ELLIPSE, 'flip:h')).toBe(true);
    expect(drawn(SHAPE_FRAME, 'flip:h')).toBe(false);
    expect(drawn(SHAPE_RECTANGLE, 'opacity:40')).toBe(false);
    // Seen through, over a picture too
    expect(drawn(SHAPE_RECTANGLE, 'effects:b,14')).toBe(true);
    expect(drawn(SHAPE_RECTANGLE, 'effects:-b,14')).toBe(false);
    expect(drawn(SHAPE_RECTANGLE, 'effects:l,14')).toBe(false);
    expect(drawn(SHAPE_TEXT, GRADIENT)).toBe(false);
    expect(drawn(SHAPE_ICON, 'flip:h')).toBe(false);
    const leaned = packFreeLook({ radius: 8, slant: 20, points: 0, opacity: 100 });
    expect(drawn(SHAPE_RECTANGLE, 'corners:9,0,0,0', leaned)).toBe(false);
  });
});
