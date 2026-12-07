// The GPU layout (criterion 2 of docs/specs/brick.md): each brick's position from its chunk's
// origin, its size, fill and style as encoded, 20 bytes an instance, in the chunk's order.
import { allocateBricks, BRICK_FILLS, type Bricks } from '@applied/contracts/brick';
import {
  CELL_SIZE,
  CHUNK_SIZE,
  chunkBricks,
  decodeChunk,
  encodeChunk,
  styleOf,
} from '@applied/contracts/chunk';
import { FILL_OFFSET, INSTANCE_BYTES, toGpuLayout } from '../../src/board/gpu-layout.js';

// A chunk encoded with ids 1, 2, 3… in its order
const encode = (cx: number, cy: number, bricks: Bricks): ArrayBuffer =>
  encodeChunk(
    cx,
    cy,
    bricks,
    Array.from(bricks.x, (_, i) => i + 1),
  );

// A brick: [x, y, width, height, fill, border, dashed, textSize]
type Row = [number, number, number, number, number, number, number, number];

// Bricks from rows, without text
function bricksOf(rows: Row[]): Bricks {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, width, height, fill, border, dashed, textSize], i) => {
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = width;
    bricks.height[i] = height;
    bricks.fill[i] = fill;
    bricks.border[i] = border;
    bricks.dashed[i] = dashed;
    bricks.textSize[i] = textSize;
  });

  return bricks;
}

// The instances of a layout, as [x, y, width, height, red, green, blue, style]
function instances(buffer: ArrayBuffer): number[][] {
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);

  return Array.from({ length: buffer.byteLength / INSTANCE_BYTES }, (_, i) => [
    ...floats.subarray(i * 5, i * 5 + 4),
    ...bytes.subarray(i * INSTANCE_BYTES + FILL_OFFSET, (i + 1) * INSTANCE_BYTES),
  ]);
}

// A fill's colour as [red, green, blue]
function rgb(fill: number): number[] {
  const color = BRICK_FILLS[fill] ?? 0;

  return [(color >>> 16) & 0xff, (color >>> 8) & 0xff, color & 0xff];
}

describe('toGpuLayout', () => {
  it("places each brick from its chunk's origin, in the chunk's order, its fill and style", () => {
    const cx = 2;
    const cy = -1;
    const bricks = bricksOf([
      [
        cx * CHUNK_SIZE + 3 * CELL_SIZE + 10.5,
        cy * CHUNK_SIZE + 7 * CELL_SIZE + 0.25,
        176,
        72,
        2,
        1,
        0,
        1,
      ],
      [cx * CHUNK_SIZE, cy * CHUNK_SIZE, 40.03125, 2047, 7, 2, 1, 3],
    ]);
    const chunk = decodeChunk(encode(cx, cy, bricks));

    const layout = toGpuLayout(chunk);

    expect(layout.byteLength).toBe(2 * INSTANCE_BYTES);
    expect(instances(layout)).toEqual([
      [3 * CELL_SIZE + 10.5, 7 * CELL_SIZE + 0.25, 176, 72, ...rgb(2), styleOf(1, 0, 1)],
      [0, 0, 40.03125, 2047, ...rgb(7), styleOf(2, 1, 3)],
    ]);
  });

  it('gives the values the chunk decodes to, for a whole chunk', () => {
    const bricks = allocateBricks(500);

    for (let i = 0; i < 500; i++) {
      bricks.x[i] = CHUNK_SIZE + ((i * 37.13) % CHUNK_SIZE);
      bricks.y[i] = 2 * CHUNK_SIZE + ((i * 91.7) % CHUNK_SIZE);
      bricks.width[i] = 40 + (i % 201);
      bricks.height[i] = 40 + (i % 81);
      bricks.fill[i] = i % 8;
      bricks.border[i] = i % 3;
      bricks.dashed[i] = i % 2;
      bricks.textSize[i] = i % 4;
    }

    const chunk = decodeChunk(encode(1, 2, bricks));
    const decoded = chunkBricks(chunk);

    expect(instances(toGpuLayout(chunk))).toEqual(
      Array.from(decoded.x, (x, i) => [
        x - CHUNK_SIZE,
        (decoded.y[i] ?? 0) - 2 * CHUNK_SIZE,
        decoded.width[i],
        decoded.height[i],
        ...rgb(decoded.fill[i] ?? 0),
        styleOf(decoded.border[i] ?? 0, decoded.dashed[i] ?? 0, decoded.textSize[i] ?? 0),
      ]),
    );
  });

  it('gives an empty layout for an empty chunk', () => {
    expect(toGpuLayout(decodeChunk(encode(0, 0, allocateBricks(0)))).byteLength).toBe(0);
  });
});
