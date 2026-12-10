// A chunk's texts by cell: each brick with a text in the cell of its top-left corner, in the
// chunk's order; a cell in view as long as one of its bricks may be.
import { allocateBricks, MAX_REACH, TURNED_OVERHANG, type Bricks } from '@applied/contracts/brick';
import { CELL_SIZE, CHUNK_CELLS, decodeChunk, encodeChunk } from '@applied/contracts/chunk';
import type { TextBlock } from '../../src/board/chunk-load.js';
import { toGpuLayout } from '../../src/board/gpu-layout.js';
import { cellInView, textCells } from '../../src/board/text-cells.js';

// A chunk encoded with ids 1, 2, 3… in its order
const encode = (cx: number, cy: number, bricks: Bricks): ArrayBuffer =>
  encodeChunk(
    cx,
    cy,
    bricks,
    Array.from(bricks.x, (_, i) => i + 1),
  );

// A chunk at (0, 0) of bricks [x, y, text, text size (M when left out)], 40 units square: its
// GPU layout and its texts
function chunkOf(rows: [number, number, string, number?][]): [ArrayBuffer, TextBlock] {
  const bricks = allocateBricks(rows.length);

  rows.forEach(([x, y, text, textSize = 1], i) => {
    bricks.textSize[i] = textSize;
    bricks.x[i] = x;
    bricks.y[i] = y;
    bricks.width[i] = 40;
    bricks.height[i] = 40;
    bricks.text[i] = text;
  });

  const chunk = decodeChunk(encode(0, 0, bricks));

  return [toGpuLayout(chunk), { offsets: chunk.textOffsets, bytes: chunk.textBytes }];
}

describe('textCells', () => {
  it('puts each brick with a text in the cell of its corner, in order, and leaves out the rest', () => {
    const rows: [number, number, string][] = [
      [10, 10, 'a'],
      [3 * CELL_SIZE + 5, 2 * CELL_SIZE, 'b'],
      [20, 30, ''],
      [CELL_SIZE - 1, 0, 'c'],
      [15 * CELL_SIZE + 100, 15 * CELL_SIZE + 100, 'd'],
    ];

    const cells = textCells(...chunkOf(rows));

    expect(cells).toEqual(
      new Map([
        [0, [0, 3]],
        [3 + 2 * CHUNK_CELLS, [1]],
        [CHUNK_CELLS * CHUNK_CELLS - 1, [4]],
      ]),
    );
  });

  it('keeps the texts of one size alone when given it, for a view where only titles are read', () => {
    const [instances, texts] = chunkOf([
      [10, 10, 'body', 1],
      [20, 20, 'title', 7],
      [3 * CELL_SIZE, 0, 'heading', 5],
      [3 * CELL_SIZE + 10, 0, 'other title', 7],
      [40, 40, '', 7],
    ]);

    expect(textCells(instances, texts, 7)).toEqual(
      new Map([
        [0, [1]],
        [3, [3]],
      ]),
    );
    expect(textCells(instances, texts, 2)).toEqual(new Map());
  });

  it('gives no cell for a chunk without texts', () => {
    expect(textCells(...chunkOf([[0, 0, '']]))).toEqual(new Map());
  });
});

describe('cellInView', () => {
  // Cell (2, 1)
  const cell = 2 + CHUNK_CELLS;
  const view = (minX: number, minY: number, maxX: number, maxY: number) => ({
    minX,
    minY,
    maxX,
    maxY,
  });

  it('is in view when the view meets it', () => {
    expect(
      cellInView(
        cell,
        view(2 * CELL_SIZE + 10, CELL_SIZE + 10, 2 * CELL_SIZE + 20, CELL_SIZE + 20),
      ),
    ).toBe(true);
  });

  it('stays in view while its largest brick, turned, may reach the view, right and down', () => {
    const right = 3 * CELL_SIZE + MAX_REACH;
    expect(cellInView(cell, view(right, CELL_SIZE, right + 10, CELL_SIZE + 10))).toBe(true);
    expect(cellInView(cell, view(right + 1, CELL_SIZE, right + 10, CELL_SIZE + 10))).toBe(false);
  });

  it('is out of view left of it or above it, past what a turned brick overhangs', () => {
    const left = 2 * CELL_SIZE - TURNED_OVERHANG;
    const above = CELL_SIZE - TURNED_OVERHANG;
    expect(cellInView(cell, view(0, CELL_SIZE, left - 1, CELL_SIZE + 10))).toBe(false);
    expect(cellInView(cell, view(0, CELL_SIZE, left, CELL_SIZE + 10))).toBe(true);
    expect(cellInView(cell, view(2 * CELL_SIZE, 0, 2 * CELL_SIZE + 10, above - 1))).toBe(false);
  });

  it("is in view just above it, where a frame's title reaches (docs/specs/frames.md)", () => {
    expect(cellInView(cell, view(2 * CELL_SIZE, 0, 2 * CELL_SIZE + 10, CELL_SIZE - 1))).toBe(true);
  });
});
