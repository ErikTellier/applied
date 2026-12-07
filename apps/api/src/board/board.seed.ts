// The squares of a test board (docs/specs/whiteboard-engine.md, `pnpm seed`):
// spread at random over a square area sized so the density stays the same whatever their count,
// sizes between 10 and 40 units, colours from a fixed palette. A seeded generator: the same count and seed always
// give the same board.
import { allocate, type Squares } from '@applied/contracts/board';

/** The smallest and the largest side of a square, in board units. */
export const MIN_SIZE = 10;
export const MAX_SIZE = 40;

// The board area a square gets on average: the side of the area is sqrt(count) times this
const SPACING = 60;

// The colours of the squares, 0xRRGGBB
const PALETTE = [
  0xe63946, 0xf4a261, 0xe9c46a, 0x2a9d8f, 0x264653, 0x457b9d, 0x8338ec, 0xff006e,
] as const;

// mulberry32's constants
const INCREMENT = 0x6d2b79f5;
const SHIFT_A = 15;
const SHIFT_B = 7;
const SHIFT_C = 14;
const MULTIPLIER = 61;
const UINT32_RANGE = 4_294_967_296;

/**
 * boardSide
 *
 * Args:    count: the number of squares
 * Returns: the side of the square area the squares are spread over, in board units
 */
export function boardSide(count: number): number {
  return Math.sqrt(count) * SPACING;
}

/**
 * generateSquares
 *
 * Args:
 *   - count: the number of squares, a non-negative integer
 *   - seed:  the generator's seed, an integer
 *
 * Returns: the squares, as the columns of the board's format
 * Purpose: a board to test the engine, the same for the same arguments
 */
export function generateSquares(count: number, seed: number): Squares {
  const { squares } = allocate(count);
  const random = mulberry32(seed);
  const side = boardSide(count);

  for (let i = 0; i < count; i++) {
    squares.x[i] = random() * side;
    squares.y[i] = random() * side;
    squares.size[i] = MIN_SIZE + random() * (MAX_SIZE - MIN_SIZE);
    squares.color[i] = PALETTE[Math.floor(random() * PALETTE.length)] ?? PALETTE[0];
  }

  return squares;
}

/**
 * mulberry32
 *
 * Args:    seed: an integer
 * Returns: a function giving the next number of the sequence, in [0, 1)
 * Purpose: a small seeded generator, Math.random being unseeded
 */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + INCREMENT) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> SHIFT_A), t | 1);
    t ^= t + Math.imul(t ^ (t >>> SHIFT_B), t | MULTIPLIER);

    return ((t ^ (t >>> SHIFT_C)) >>> 0) / UINT32_RANGE;
  };
}
