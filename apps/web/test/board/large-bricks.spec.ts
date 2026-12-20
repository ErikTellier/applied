// The bricks past 2 047 units (docs/specs/layouts-without-limits.md, step 1): listed with their
// reach when their chunk is loaded, none for a chunk without one; met by a click, kept in a
// rectangle, drawn with their text and routed around however far from their corner.
import { allocateBricks, angleStep } from '@applied/contracts/brick';
import { CHUNK_SIZE, decodeChunk, encodeChunk } from '@applied/contracts/chunk';
import { Obstacles } from '../../src/board/arrow-obstacles.js';
import { toGpuLayout } from '../../src/board/gpu-layout.js';
import { brickAt, bricksWithin } from '../../src/board/hit-test.js';
import { largeBricks, largeMeet } from '../../src/board/large-bricks.js';
import { keyOf, LiveLayer, type BakedChunk } from '../../src/board/live-layer.js';
import { cellInView, LARGE_CELL, textCells } from '../../src/board/text-cells.js';

// A chunk as it is loaded, of bricks [id, x, y, width, height, angle] from its origin, each with a
// text
function loaded(cx: number, cy: number, rows: number[][]): BakedChunk {
  const bricks = allocateBricks(rows.length);
  rows.forEach(([, x, y, width, height, angle = 0], i) => {
    bricks.x[i] = cx * CHUNK_SIZE + (x ?? 0);
    bricks.y[i] = cy * CHUNK_SIZE + (y ?? 0);
    bricks.width[i] = width ?? 0;
    bricks.height[i] = height ?? 0;
    bricks.angle[i] = angleStep(angle);
    bricks.text[i] = 'a';
    bricks.fill[i] = 1;
  });
  const chunk = decodeChunk(
    encodeChunk(
      cx,
      cy,
      bricks,
      rows.map(([id]) => id ?? 0),
    ),
  );
  const instances = toGpuLayout(chunk);

  return {
    key: `${String(cx)},${String(cy)}`,
    cx,
    cy,
    instances,
    ids: Uint32Array.from(rows, ([id]) => id ?? 0),
    texts: { offsets: chunk.textOffsets, bytes: chunk.textBytes },
    order: Uint32Array.from(rows, (_, i) => i),
    byId: Uint32Array.from(rows, (_, i) => i),
    large: largeBricks(chunk, instances),
  };
}

const WIDE = [3, 100, 100, 30_000, 12_000];

describe('largeBricks', () => {
  it('lists those past 2 047 units with their sides kept, none for a chunk without one', () => {
    expect(loaded(0, 0, [[1, 0, 0, 2047, 2047]]).large).toBeUndefined();

    const chunk = loaded(0, 0, [[2, 0, 0, 100, 100], WIDE]);
    expect(Array.from(chunk.large?.index ?? [])).toEqual([1]);
    expect(chunk.large?.reach.maxX).toBeGreaterThanOrEqual(30_100);
    expect(chunk.large?.reach.maxX).toBeLessThan(31_000);
  });

  it('meets what they reach, from their chunk’s origin', () => {
    const { large } = loaded(0, 0, [WIDE]);
    const at = (minX: number, minY: number) => ({ minX, minY, maxX: minX + 10, maxY: minY + 10 });

    expect(largeMeet(large, 0, 0, at(29_000, 11_000))).toBe(true);
    expect(largeMeet(large, 0, 0, at(29_000, 14_000))).toBe(false);
    expect(largeMeet(large, CHUNK_SIZE, 0, at(29_000, 11_000))).toBe(false);
    expect(largeMeet(undefined, 0, 0, at(0, 0))).toBe(false);
  });
});

describe('a large brick on the board', () => {
  it('is met far from its corner, a chunk away, over a brick drawn before it', () => {
    const layer = new LiveLayer();
    layer.addChunk(loaded(0, 0, [[1, 20_000, 20_000, 30_000, 30_000]]));
    layer.addChunk(loaded(1, 1, [[2, 10_000, 10_000, 100, 100]]));

    expect(brickAt(layer, 49_000, 49_000)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 49_000, 51_000)).toBeUndefined();
    expect(brickAt(layer, 49_000, 5_000)).toBeUndefined();
  });

  it('is met where it is turned, two chunks from its corner', () => {
    const layer = new LiveLayer();
    // An eighth of a turn about (48 000, 16 500): its right end at 48 000 + 11 314, 27 814
    layer.addChunk(loaded(0, 0, [[1, 32_000, 16_000, 32_000, 1_000, 0.125]]));

    expect(brickAt(layer, 48_000 + 10_000, 16_500 + 10_000)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 48_000 - 10_000, 16_500 - 10_000)?.key).toBe(keyOf(1));
    expect(brickAt(layer, 62_000, 16_500)).toBeUndefined();
  });

  it('is taken by a rectangle that holds it whole, and by no smaller one', () => {
    const layer = new LiveLayer();
    layer.addChunk(loaded(0, 0, [WIDE]));
    const within = (maxX: number) =>
      bricksWithin(layer, { minX: 0, minY: 0, maxX, maxY: 20_000 }).length;

    expect(within(31_000)).toBe(1);
    expect(within(30_000)).toBe(0);
  });

  it('has its text in a cell of its own, in view as far as it reaches', () => {
    const chunk = loaded(0, 0, [[2, 0, 0, 100, 100], WIDE]);
    const cells = textCells(chunk.instances, chunk.texts, undefined, chunk.large);

    expect(cells.get(0)).toEqual([0]);
    expect(cells.get(LARGE_CELL)).toEqual([1]);

    const view = { minX: 29_000, minY: 11_000, maxX: 29_100, maxY: 11_100 };
    expect(cellInView(LARGE_CELL, view, chunk.large?.reach)).toBe(true);
    expect(
      cellInView(LARGE_CELL, { ...view, minY: 14_000, maxY: 14_100 }, chunk.large?.reach),
    ).toBe(false);
  });

  it('is routed around, saved or live', () => {
    const around = (layer: LiveLayer): number =>
      new Obstacles(layer).query(29_000, 6_000, 29_100, 6_100, NaN, NaN, 0, 0, 1, 1);
    const saved = new LiveLayer();
    saved.addChunk(loaded(0, 0, [WIDE]));
    expect(around(saved)).toBe(1);

    const live = new LiveLayer();
    const brick = saved.bakedFields(3) ?? null;
    live.put('new', undefined, brick, 0);
    expect(around(live)).toBe(1);
  });
});
