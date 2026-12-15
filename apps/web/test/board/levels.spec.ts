// The frame's work by zoom (criterion 4 of docs/specs/engine-optimisation.md): below 1/64 px per
// unit the tiles alone; above, the visible loaded chunks' bricks, and the tiles of the visible
// chunks not loaded yet underneath.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { chunkKey } from '../../src/board/gpu-layout.js';
import { frameWork, OVERHANG, SQUARES_MIN_SCALE, type Place } from '../../src/board/levels.js';

// A board of 3 × 2 chunks, all non-empty, its bricks reaching 30 units past the last ones
const CHUNKS: Place[] = Array.from({ length: 6 }, (_, i) => ({ cx: i % 3, cy: Math.floor(i / 3) }));
const BOARD = { minX: 0, minY: 0, maxX: 3 * CHUNK_SIZE + 30, maxY: 2 * CHUNK_SIZE + 30 };

// The whole board in view, and a view inside chunk (1, 0)
const ALL = { minX: -100, minY: -100, maxX: 4 * CHUNK_SIZE, maxY: 3 * CHUNK_SIZE };
// past the overhang of chunk (0, 0)'s bricks and their shadows
const INSIDE = { minX: CHUNK_SIZE + 3_100, minY: 100, maxX: CHUNK_SIZE + 3_500, maxY: 500 };

const keys = (places: Place[]): string[] => places.map(({ cx, cy }) => chunkKey(cx, cy));
const loadedOf = (...places: [number, number][]): Set<string> =>
  new Set(places.map(([cx, cy]) => chunkKey(cx, cy)));
const EVERY = loadedOf([0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1]);

describe('frameWork', () => {
  it('draws the tiles alone below 1/64 px per unit, even with every chunk loaded', () => {
    const work = frameWork(ALL, SQUARES_MIN_SCALE / 2, BOARD, CHUNKS, EVERY);

    expect(keys(work.tiles)).toEqual([
      '0,0',
      '1,0',
      '2,0',
      '3,0',
      '0,1',
      '1,1',
      '2,1',
      '3,1',
      '0,2',
      '1,2',
      '2,2',
      '3,2',
    ]);
    expect(work.squares).toEqual([]);
  });

  it('keeps the tiles within the board, where they may exist', () => {
    const work = frameWork(
      {
        minX: -5 * CHUNK_SIZE,
        minY: -5 * CHUNK_SIZE,
        maxX: 0.5 * CHUNK_SIZE,
        maxY: 0.5 * CHUNK_SIZE,
      },
      SQUARES_MIN_SCALE / 2,
      BOARD,
      CHUNKS,
      EVERY,
    );

    expect(keys(work.tiles)).toEqual(['0,0']);
  });

  it('draws no tile when the view is off the board', () => {
    const away = { minX: 10 * CHUNK_SIZE, minY: 0, maxX: 11 * CHUNK_SIZE, maxY: 100 };

    expect(frameWork(away, SQUARES_MIN_SCALE / 2, BOARD, CHUNKS, EVERY)).toEqual({
      tiles: [],
      squares: [],
    });
  });

  it('draws the squares of the visible loaded chunks from 1/64 px per unit, no tile', () => {
    const work = frameWork(ALL, SQUARES_MIN_SCALE, BOARD, CHUNKS, EVERY);

    expect(keys(work.squares)).toEqual(['0,0', '1,0', '2,0', '0,1', '1,1', '2,1']);
    expect(work.tiles).toEqual([]);
  });

  it('draws only the chunks the view touches, their overhang included', () => {
    expect(keys(frameWork(INSIDE, 1, BOARD, CHUNKS, EVERY).squares)).toEqual(['1,0']);

    // Inside chunk (1, 0): within the overhang of chunk (0, 0)'s bricks, then past it
    const edge = (x: number) => ({ minX: x, minY: 10, maxX: x + 1, maxY: 20 });
    expect(
      keys(frameWork(edge(CHUNK_SIZE + OVERHANG - 1), 1, BOARD, CHUNKS, EVERY).squares),
    ).toEqual(['0,0', '1,0']);
    expect(
      keys(frameWork(edge(CHUNK_SIZE + OVERHANG + 1), 1, BOARD, CHUNKS, EVERY).squares),
    ).toEqual(['1,0']);
  });

  it('draws the tile of a visible chunk not loaded yet, under the loaded ones', () => {
    const work = frameWork(ALL, 1, BOARD, CHUNKS, loadedOf([0, 0], [2, 1]));

    expect(keys(work.squares)).toEqual(['0,0', '2,1']);
    expect(keys(work.tiles)).toEqual(
      // (3, 0), (0, 2)... carry the overhang of chunks not loaded; (3, 2) that of (2, 1), loaded
      ['1,0', '2,0', '3,0', '0,1', '1,1', '3,1', '0,2', '1,2', '2,2'],
    );
  });

  it("keeps an empty chunk's tile only while a chunk overhanging it is not loaded", () => {
    // Column 3 holds no chunk: its tiles show the overhang of column 2
    const waiting = frameWork(ALL, 1, BOARD, CHUNKS, loadedOf([0, 0], [1, 0], [0, 1], [1, 1]));

    expect(keys(waiting.tiles)).toEqual(['2,0', '3,0', '2,1', '3,1', '2,2', '3,2']);
    expect(frameWork(ALL, 1, BOARD, CHUNKS, EVERY).tiles).toEqual([]);
  });
});
