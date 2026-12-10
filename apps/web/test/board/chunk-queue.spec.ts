// The chunk queue (criterion 5 of docs/specs/engine-optimisation.md): at most MAX_IN_FLIGHT in flight, those on
// screen first, nearest the view's centre first, re-ranked when the view moves.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import { chunkBounds, MAX_IN_FLIGHT, nextChunks } from '../../src/board/chunk-queue.js';

// The chunks of a 4 × 4 board, row by row
const BOARD = Array.from({ length: 16 }, (_, i) => ({ cx: i % 4, cy: Math.floor(i / 4) }));

// A view of `chunks` chunks a side, centred on board point (x, y)
function viewAround(x: number, y: number, chunks: number) {
  const half = (chunks * CHUNK_SIZE) / 2;

  return { minX: x - half, minY: y - half, maxX: x + half, maxY: y + half };
}

const places = (chunks: { cx: number; cy: number }[]): string[] =>
  chunks.map(({ cx, cy }) => `${String(cx)},${String(cy)}`);

describe('nextChunks', () => {
  it('counts a chunk seen by any of several views, an inside one among them', () => {
    // Two views a chunk wide: one on chunk (0, 0), one on chunk (3, 3)
    const views = [
      viewAround(CHUNK_SIZE / 2, CHUNK_SIZE / 2, 0.5),
      viewAround(3.5 * CHUNK_SIZE, 3.5 * CHUNK_SIZE, 0.5),
    ];
    const next = places(nextChunks(BOARD, 0, views));

    expect(next.slice(0, 2).sort()).toEqual(['0,0', '3,3']);
  });

  it('asks for MAX_IN_FLIGHT at most, the nearest to the centre first', () => {
    const view = viewAround(2 * CHUNK_SIZE, 2 * CHUNK_SIZE, 8);

    const next = nextChunks(BOARD, 0, view);

    expect(next).toHaveLength(MAX_IN_FLIGHT);
    // The centre of the board: the four chunks around it first
    expect(places(next.slice(0, 4)).sort()).toEqual(['1,1', '1,2', '2,1', '2,2']);
  });

  it('only fills the room left by those in flight', () => {
    const view = viewAround(0, 0, 8);

    expect(nextChunks(BOARD, MAX_IN_FLIGHT - 1, view)).toHaveLength(1);
    expect(nextChunks(BOARD, MAX_IN_FLIGHT, view)).toEqual([]);
    expect(nextChunks(BOARD, MAX_IN_FLIGHT + 2, view)).toEqual([]);
  });

  it('puts the chunks on screen first, even farther from the centre', () => {
    // A thin view along the top row, centred far to the right of it
    const view = { minX: 0, minY: 0, maxX: 4 * CHUNK_SIZE, maxY: 10 };
    const pending = BOARD.filter(({ cx, cy }) => !(cy === 0 && cx > 1));

    const next = nextChunks(pending, MAX_IN_FLIGHT - 2, view);

    expect(places(next)).toEqual(['1,0', '0,0']);
  });

  it('ranks again when the view moves', () => {
    const corner = nextChunks(
      BOARD,
      MAX_IN_FLIGHT - 1,
      viewAround(0.5 * CHUNK_SIZE, 0.5 * CHUNK_SIZE, 1),
    );
    const opposite = nextChunks(
      BOARD,
      MAX_IN_FLIGHT - 1,
      viewAround(3.5 * CHUNK_SIZE, 3.5 * CHUNK_SIZE, 1),
    );

    expect(places(corner)).toEqual(['0,0']);
    expect(places(opposite)).toEqual(['3,3']);
  });

  it('asks for nothing when nothing is pending', () => {
    expect(nextChunks([], 0, viewAround(0, 0, 1))).toEqual([]);
  });
});

describe('chunkBounds', () => {
  it('covers CHUNK_SIZE units a side from the chunk origin', () => {
    expect(chunkBounds(-1, 2)).toEqual({
      minX: -CHUNK_SIZE,
      minY: 2 * CHUNK_SIZE,
      maxX: 0,
      maxY: 3 * CHUNK_SIZE,
    });
  });
});
