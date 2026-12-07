// The GPU layout (criterion 2 of docs/specs/engine-optimisation.md): each square's position from
// its chunk's origin, its size and colour as encoded, 16 bytes an instance, in the chunk's order.
import { allocate, type Squares } from '@applied/contracts/board';
import {
  CELL_SIZE,
  CHUNK_SIZE,
  chunkSquares,
  decodeChunk,
  encodeChunk,
} from '@applied/contracts/chunk';
import { INSTANCE_BYTES, toGpuLayout } from '../../src/board/gpu-layout.js';

// Squares from [x, y, size, color] rows
function squaresOf(rows: [number, number, number, number][]): Squares {
  const { squares } = allocate(rows.length);

  rows.forEach(([x, y, size, color], i) => {
    squares.x[i] = x;
    squares.y[i] = y;
    squares.size[i] = size;
    squares.color[i] = color;
  });

  return squares;
}

// The instances of a layout, as [x, y, size, r, g, b, a]
function instances(buffer: ArrayBuffer): number[][] {
  const floats = new Float32Array(buffer);
  const bytes = new Uint8Array(buffer);

  return Array.from({ length: buffer.byteLength / INSTANCE_BYTES }, (_, i) => [
    floats[i * 4] ?? 0,
    floats[i * 4 + 1] ?? 0,
    floats[i * 4 + 2] ?? 0,
    ...bytes.subarray(i * INSTANCE_BYTES + 12, i * INSTANCE_BYTES + 16),
  ]);
}

// The squares moved by (dx, dy)
function shifted(squares: Squares, dx: number, dy: number): Squares {
  const moved = allocate(squares.x.length).squares;
  moved.x.set(squares.x.map((x) => x + dx));
  moved.y.set(squares.y.map((y) => y + dy));
  moved.size.set(squares.size);
  moved.color.set(squares.color);

  return moved;
}

describe('toGpuLayout', () => {
  it("places each square from its chunk's origin, in the chunk's order, opaque", () => {
    const cx = 2;
    const cy = -1;
    const squares = squaresOf([
      [
        cx * CHUNK_SIZE + 3 * CELL_SIZE + 10.5,
        cy * CHUNK_SIZE + 7 * CELL_SIZE + 0.25,
        40,
        0xff8800,
      ],
      [cx * CHUNK_SIZE, cy * CHUNK_SIZE, 10.03125, 0x0000ff],
    ]);
    const chunk = decodeChunk(encodeChunk(cx, cy, squares));

    const layout = toGpuLayout(chunk);

    expect(layout.byteLength).toBe(2 * INSTANCE_BYTES);
    expect(instances(layout)).toEqual([
      [3 * CELL_SIZE + 10.5, 7 * CELL_SIZE + 0.25, 40, 0xff, 0x88, 0x00, 255],
      [0, 0, 10.03125, 0, 0, 0xff, 255],
    ]);
  });

  it('gives the values the chunk decodes to, for a whole chunk', () => {
    const { squares } = allocate(500);

    for (let i = 0; i < 500; i++) {
      squares.x[i] = (i * 37.13) % CHUNK_SIZE;
      squares.y[i] = (i * 91.7) % CHUNK_SIZE;
      squares.size[i] = 10 + (i % 31);
      squares.color[i] = i * 33_331;
    }

    const chunk = decodeChunk(encodeChunk(1, 2, shifted(squares, CHUNK_SIZE, 2 * CHUNK_SIZE)));
    const decoded = chunkSquares(chunk);
    const originX = CHUNK_SIZE;
    const originY = 2 * CHUNK_SIZE;

    expect(instances(toGpuLayout(chunk))).toEqual(
      Array.from(decoded.x, (x, i) => [
        x - originX,
        (decoded.y[i] ?? 0) - originY,
        decoded.size[i],
        ((decoded.color[i] ?? 0) >> 16) & 0xff,
        ((decoded.color[i] ?? 0) >> 8) & 0xff,
        (decoded.color[i] ?? 0) & 0xff,
        255,
      ]),
    );
  });

  it('gives an empty layout for an empty chunk', () => {
    expect(toGpuLayout(decodeChunk(encodeChunk(0, 0, allocate(0).squares))).byteLength).toBe(0);
  });
});
