// Hit testing (docs/specs/selection.md, criteria 1 and 2): the brick drawn on top at a point, a
// hidden baked copy never, one overhanging from a neighbouring chunk included; the bricks wholly
// within a rectangle, in their order, the MAX_SELECTED drawn last when there are more. A frame met
// on its title or its border's band alone, behind every other brick (docs/specs/frames.md).
import type { BrickFields } from '@applied/contracts/change';
import { FRAME_TITLE_GAP, SHAPE_ELLIPSE, SHAPE_FRAME, SHAPE_TEXT } from '@applied/contracts/brick';
import { CHUNK_SIZE, letteringOf, styleOf } from '@applied/contracts/chunk';
import { SHAPE_STROKE } from '@applied/contracts/brick';
import { STROKE_MEDIUM, STROKE_PEN, toBase64 } from '@applied/contracts/stroke';
import { brickAt, bricksWithin, MAX_SELECTED } from '../../src/board/hit-test.js';
import { keepStroke } from '../../src/board/stroke-shape.js';
import { FILL_OFFSET, INSTANCE_BYTES, LOOK_OFFSET } from '../../src/board/gpu-layout.js';
import { DEFAULT_LOOK, packLook } from '@applied/contracts/look';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';

// A chunk at (cx, cy) whose bricks are given as [id, x, y, width, height, shape] from its origin
function chunk(cx: number, cy: number, orderBase: number, bricks: number[][]): BakedChunk {
  const instances = new ArrayBuffer(bricks.length * INSTANCE_BYTES);
  const floats = new Float32Array(instances);
  const bytes = new Uint8Array(instances);
  bricks.forEach(([, x, y, w, h, shape = 0], i) => {
    floats.set([x ?? 0, y ?? 0, w ?? 0, h ?? 0], (i * INSTANCE_BYTES) / 4);
    bytes[i * INSTANCE_BYTES + FILL_OFFSET + 2] = letteringOf(1, 0, shape === SHAPE_TEXT ? 1 : 0);
    bytes[i * INSTANCE_BYTES + FILL_OFFSET + 3] = styleOf(
      1,
      0,
      0,
      shape === SHAPE_TEXT ? 0 : shape,
    );
  });
  const offsets = new Uint32Array(bricks.length + 1);

  return {
    key: `${String(cx)},${String(cy)}`,
    cx,
    cy,
    instances,
    ids: Uint32Array.from(bricks.map(([id]) => id ?? 0)),
    texts: { offsets, bytes: new Uint8Array(0) },
    order: Uint32Array.from(
      Uint32Array.from(bricks.map(([id]) => id ?? 0)),
      (_, i) => orderBase + i,
    ),
    byId: Uint32Array.from(Uint32Array.from(bricks.map(([id]) => id ?? 0)), (_, i) => i),
  };
}

const fields = (x: number, y: number, width = 100, height = 50): BrickFields => ({
  locked: false,
  role: 0,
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
  shape: 0,
  handSized: false,
  color: 0,
  points: '',
  order: 10_000,
  groups: [],
  angle: 0,
});

describe('brickAt', () => {
  it('meets a stroke near its line, not elsewhere in its box (docs/specs/pencil.md)', () => {
    const layer = new LiveLayer();
    // A diagonal from (0, 0) to (200, 200)
    const [stroke] = keepStroke(
      [0, 1, 2].map((i) => ({ x: i * 100, y: i * 100, pressure: undefined, time: i * 16 })),
      STROKE_MEDIUM,
      STROKE_PEN,
      1,
    );

    if (!stroke) {
      throw new Error('no stroke');
    }

    layer.put(
      keyOf(5),
      5,
      {
        ...fields(stroke.x, stroke.y, stroke.width, stroke.height),
        shape: SHAPE_STROKE,
        fill: 0,
        border: 0,
        textSize: 0,
        points: toBase64(stroke.points),
      },
      0,
    );

    expect(brickAt(layer, 100, 102)?.key).toBe(keyOf(5));
    expect(brickAt(layer, 180, 20)).toBeUndefined();
  });

  it('finds the brick drawn on top where several overlap', () => {
    const layer = new LiveLayer();
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 10, 10, 100, 100],
        [2, 50, 50, 100, 100],
        [3, 500, 500, 100, 100],
      ]),
    );

    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(2));
    expect(brickAt(layer, 20, 20)).toMatchObject({ key: keyOf(1), x: 10, y: 10, width: 100 });
    expect(brickAt(layer, 300, 300)).toBeUndefined();
  });

  it('never finds a hidden baked copy, and finds its live brick at its new place, with its rank', () => {
    const layer = new LiveLayer();
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 10, 10, 100, 100],
        [2, 50, 50, 100, 100],
      ]),
    );

    // Brick 2 moved away: under (60, 60) brick 1 only
    // A move keeps its order (docs/specs/stacking-order.md)
    layer.put(keyOf(2), 2, { ...fields(1_000, 1_000), order: 1 }, 0);

    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 1_010, 1_010)).toMatchObject({ key: keyOf(2), rank: 1 });

    // Moved back over brick 1: on top, as its rank is
    layer.put(keyOf(2), 2, { ...fields(0, 0, 200, 200), order: 1 }, 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(2));

    // A brick live under one of a higher order stays under it
    layer.put(keyOf(1), 1, { ...fields(0, 0, 300, 300), order: 0 }, 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(2));

    // Deleted: found no more
    layer.put(keyOf(2), 2, null, 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(1));
  });

  it('finds a brick overhanging from the chunks left of, above and above-left of the point', () => {
    const layer = new LiveLayer();
    const edge = CHUNK_SIZE - 20;
    layer.addChunk(chunk(0, 0, 0, [[1, edge, edge, 100, 100]]));
    layer.addChunk(chunk(1, 0, 1, [[2, 10, edge, 100, 100]]));
    layer.addChunk(chunk(0, 1, 2, [[3, edge, 10, 100, 100]]));

    // Point in chunk (1, 1): brick 1 overhangs from above-left
    expect(brickAt(layer, CHUNK_SIZE + 5, CHUNK_SIZE + 5)?.key).toBe(keyOf(1));
    // In chunk (1, 1) further right: brick 2, from above
    expect(brickAt(layer, CHUNK_SIZE + 60, CHUNK_SIZE + 5)?.key).toBe(keyOf(2));
    // In chunk (1, 1) further down: brick 3, from the left
    expect(brickAt(layer, CHUNK_SIZE + 5, CHUNK_SIZE + 50)?.key).toBe(keyOf(3));
  });

  it('ranks a later chunk’s brick over an earlier one’s', () => {
    const layer = new LiveLayer();
    layer.addChunk(chunk(0, 0, 0, [[1, CHUNK_SIZE - 50, 0, 100, 100]]));
    layer.addChunk(chunk(1, 0, 1, [[2, 0, 0, 100, 100]]));

    expect(brickAt(layer, CHUNK_SIZE + 10, 10)?.key).toBe(keyOf(2));
  });

  it('meets an ellipse inside its outline only, the brick under its corner through it', () => {
    const layer = new LiveLayer();
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 0, 0, 400, 400],
        [2, 100, 100, 200, 100, SHAPE_ELLIPSE],
      ]),
    );

    // In the ellipse's box corner: the rectangle under it
    expect(brickAt(layer, 105, 105)?.key).toBe(keyOf(1));
    // Inside its outline, its edge included
    expect(brickAt(layer, 200, 150)).toMatchObject({ key: keyOf(2), shape: SHAPE_ELLIPSE });
    expect(brickAt(layer, 100, 150)?.key).toBe(keyOf(2));

    // A live ellipse likewise
    layer.put('e', undefined, { ...fields(1_000, 1_000, 200, 100), shape: SHAPE_ELLIPSE }, 5);
    expect(brickAt(layer, 1_005, 1_005)).toBeUndefined();
    expect(brickAt(layer, 1_100, 1_050)?.key).toBe('e');
  });
});

describe('brickAt, looks (docs/specs/shape-settings.md)', () => {
  it('meets a hexagon inside its outline only, a baked one and a live one', () => {
    const hexagon = packLook({ ...DEFAULT_LOOK, points: 3 });
    const baked = chunk(0, 0, 0, [[1, 100, 100, 200, 100]]);
    new Uint16Array(baked.instances)[LOOK_OFFSET / 2] = hexagon;
    const layer = new LiveLayer();
    layer.addChunk(baked);

    // Its left end is a point half its height deep, its tip rounded by the default radius: beside
    // the point, nothing
    expect(brickAt(layer, 104, 104)).toBeUndefined();
    expect(brickAt(layer, 106, 150)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 200, 150)?.key).toBe(keyOf(1));

    layer.put('h', undefined, { ...fields(1_000, 1_000, 200, 100), look: hexagon }, 5);
    expect(brickAt(layer, 1_004, 1_004)).toBeUndefined();
    expect(brickAt(layer, 1_100, 1_050)?.key).toBe('h');
  });

  it('meets a brick under 12 pixels on the screen within 6 pixels of its centre', () => {
    const layer = new LiveLayer();
    layer.put('dot', undefined, fields(100, 100, 8, 8), 5);

    // At zoom 1 the dot is 8 pixels: a press 5 pixels right of its edge, 9 from its centre, misses;
    // one 6 from its centre meets it
    expect(brickAt(layer, 113, 104, { band: 0, scale: 1 })).toBeUndefined();
    expect(brickAt(layer, 110, 104, { band: 0, scale: 1 })?.key).toBe('dot');
    // At zoom 4 it is 32 pixels: its box alone
    expect(brickAt(layer, 109, 104, { band: 0, scale: 4 })).toBeUndefined();
  });
});

describe('bricksWithin', () => {
  it('gives the bricks wholly within, in their order, live ones included', () => {
    const layer = new LiveLayer();
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 10, 10, 100, 100],
        [2, 50, 50, 100, 100],
        [3, 150, 10, 100, 100],
      ]),
    );
    layer.put('new', undefined, fields(20, 120), 0);

    const found = bricksWithin(layer, { minX: 0, minY: 0, maxX: 200, maxY: 200 });

    // Brick 3 crosses the edge: left out
    expect(found.map((hit) => hit.key)).toEqual([keyOf(1), keyOf(2), 'new']);
  });

  it('keeps the MAX_SELECTED drawn last when it holds more', () => {
    const layer = new LiveLayer();
    const bricks = Array.from({ length: MAX_SELECTED + 5 }, (_, i) => [i + 1, i, 0, 40, 40]);
    layer.addChunk(chunk(0, 0, 0, bricks));

    const found = bricksWithin(layer, { minX: 0, minY: 0, maxX: 2 * MAX_SELECTED, maxY: 100 });

    expect(found).toHaveLength(MAX_SELECTED);
    expect(found[0]?.key).toBe(keyOf(6));
    expect(found.at(-1)?.key).toBe(keyOf(MAX_SELECTED + 5));
  });
});

describe('brickAt, frames (docs/specs/frames.md)', () => {
  // A frame of 800 by 600 at (100, 1000), titled "Services" at M, ranked after a box inside it
  function framed(): LiveLayer {
    const layer = new LiveLayer();
    const base = chunk(0, 0, 0, [
      [1, 300, 1200, 100, 50],
      [2, 100, 1000, 800, 600],
    ]);
    const bytes = new Uint8Array(base.instances);
    bytes[INSTANCE_BYTES + FILL_OFFSET + 2] = letteringOf(1, 0, 0, 1);
    bytes[INSTANCE_BYTES + FILL_OFFSET + 3] = styleOf(1, 0, 0);
    const title = new TextEncoder().encode('Services');
    layer.addChunk({
      ...base,
      texts: { offsets: Uint32Array.of(0, 0, title.length), bytes: title },
    });

    return layer;
  }

  const reach = { band: 8 };
  // Every character 7 units at M
  const measure = (text: string): number => Array.from(text).length * 0.5;

  it('finds the box over the frame whatever their ranks, and nothing in its empty inside', () => {
    const layer = framed();

    expect(brickAt(layer, 320, 1220, reach)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 600, 1400, reach)).toBeUndefined();
  });

  it('finds the frame within the band along its border, either side of it', () => {
    const layer = framed();

    expect(brickAt(layer, 105, 1300, reach)).toMatchObject({ key: keyOf(2), shape: SHAPE_FRAME });
    expect(brickAt(layer, 94, 1300, reach)?.key).toBe(keyOf(2));
    expect(brickAt(layer, 500, 1606, reach)?.key).toBe(keyOf(2));
    expect(brickAt(layer, 120, 1300, reach)).toBeUndefined();
    // With no band, its very border alone
    expect(brickAt(layer, 105, 1300)).toBeUndefined();
    expect(brickAt(layer, 100, 1300)?.key).toBe(keyOf(2));
  });

  it('finds the frame on its title, as wide as the title once measured', () => {
    const layer = framed();
    const titleY = 1000 - FRAME_TITLE_GAP - 10;

    expect(brickAt(layer, 130, titleY, reach)?.key).toBe(keyOf(2));
    // "Services" is 56 units wide: past it, nothing once the font is there
    expect(brickAt(layer, 300, titleY, { band: 8, measure })).toBeUndefined();
    expect(brickAt(layer, 150, titleY, { band: 8, measure })?.key).toBe(keyOf(2));
    expect(brickAt(layer, 300, titleY, reach)?.key).toBe(keyOf(2));
  });

  it('finds a title reaching into the chunk above its frame', () => {
    const layer = new LiveLayer();
    const base = chunk(0, 1, 0, [[3, 100, 10, 800, 600]]);
    const bytes = new Uint8Array(base.instances);
    bytes[FILL_OFFSET + 2] = letteringOf(1, 0, 0, 1);
    const title = new TextEncoder().encode('Lanes');
    layer.addChunk({ ...base, texts: { offsets: Uint32Array.of(0, title.length), bytes: title } });

    expect(brickAt(layer, 120, CHUNK_SIZE - 10, reach)?.key).toBe(keyOf(3));
  });

  it('finds a live frame as a baked one, behind a live box', () => {
    const layer = new LiveLayer();
    layer.put('f', undefined, { ...fields(0, 0, 800, 600), shape: SHAPE_FRAME, text: 'Lanes' }, 1);
    layer.put('b', undefined, fields(100, 100), 2);

    expect(brickAt(layer, 120, 120, reach)?.key).toBe('b');
    expect(brickAt(layer, 400, 400, reach)).toBeUndefined();
    expect(brickAt(layer, 4, 300, reach)?.key).toBe('f');
    expect(brickAt(layer, 20, -16, reach)?.key).toBe('f');
  });
});
