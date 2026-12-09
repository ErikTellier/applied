// Hit testing (docs/specs/selection.md, criteria 1 and 2): the brick drawn on top at a point, a
// hidden baked copy never, one overhanging from a neighbouring chunk included; the bricks wholly
// within a rectangle, in their order, the MAX_SELECTED drawn last when there are more.
import type { BrickFields } from '@applied/contracts/change';
import { SHAPE_ELLIPSE, SHAPE_TEXT } from '@applied/contracts/brick';
import { CHUNK_SIZE, letteringOf, styleOf } from '@applied/contracts/chunk';
import { brickAt, bricksWithin, MAX_SELECTED } from '../../src/board/hit-test.js';
import { FILL_OFFSET, INSTANCE_BYTES } from '../../src/board/gpu-layout.js';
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
    orderBase,
  };
}

const fields = (x: number, y: number, width = 100, height = 50): BrickFields => ({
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
});

describe('brickAt', () => {
  it('finds the brick drawn on top where several overlap', () => {
    const layer = new LiveLayer(100);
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
    const layer = new LiveLayer(100);
    layer.addChunk(
      chunk(0, 0, 0, [
        [1, 10, 10, 100, 100],
        [2, 50, 50, 100, 100],
      ]),
    );

    // Brick 2 moved away: under (60, 60) brick 1 only
    layer.put(keyOf(2), 2, fields(1_000, 1_000), 0);

    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 1_010, 1_010)).toMatchObject({ key: keyOf(2), rank: 1 });

    // Moved back over brick 1: on top, as its rank is
    layer.put(keyOf(2), 2, fields(0, 0, 200, 200), 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(2));

    // A brick live under one baked after it stays under it
    layer.put(keyOf(1), 1, fields(0, 0, 300, 300), 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(2));

    // Deleted: found no more
    layer.put(keyOf(2), 2, null, 0);
    expect(brickAt(layer, 60, 60)?.key).toBe(keyOf(1));
  });

  it('finds a brick overhanging from the chunks left of, above and above-left of the point', () => {
    const layer = new LiveLayer(100);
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
    const layer = new LiveLayer(100);
    layer.addChunk(chunk(0, 0, 0, [[1, CHUNK_SIZE - 50, 0, 100, 100]]));
    layer.addChunk(chunk(1, 0, 1, [[2, 0, 0, 100, 100]]));

    expect(brickAt(layer, CHUNK_SIZE + 10, 10)?.key).toBe(keyOf(2));
  });

  it('meets an ellipse inside its outline only, the brick under its corner through it', () => {
    const layer = new LiveLayer(100);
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

describe('bricksWithin', () => {
  it('gives the bricks wholly within, in their order, live ones included', () => {
    const layer = new LiveLayer(100);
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
    const layer = new LiveLayer(10_000);
    const bricks = Array.from({ length: MAX_SELECTED + 5 }, (_, i) => [i + 1, i, 0, 40, 40]);
    layer.addChunk(chunk(0, 0, 0, bricks));

    const found = bricksWithin(layer, { minX: 0, minY: 0, maxX: 2 * MAX_SELECTED, maxY: 100 });

    expect(found).toHaveLength(MAX_SELECTED);
    expect(found[0]?.key).toBe(keyOf(6));
    expect(found.at(-1)?.key).toBe(keyOf(MAX_SELECTED + 5));
  });
});
