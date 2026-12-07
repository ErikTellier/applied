// A seeded random sequence for the tests: many cases, the same at every run.
import { allocate, type Squares } from '@applied/contracts/board';

/**
 * seeded
 *
 * Args:    seed: an integer
 * Returns: a function giving the next number in [0, 1) (an LCG, enough for test cases)
 */
export function seeded(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 4_294_967_296;
  };
}

/**
 * randomSquares
 *
 * Args:    count: how many; side: the side of the area they lie in; random: the sequence
 * Returns: squares in [0, side), sides from 1 to 50, so that some overflow their cell
 */
export function randomSquares(count: number, side: number, random: () => number): Squares {
  const { squares } = allocate(count);

  for (let i = 0; i < count; i++) {
    squares.x[i] = random() * side;
    squares.y[i] = random() * side;
    squares.size[i] = 1 + random() * 49;
    squares.color[i] = 0xffffff;
  }

  return squares;
}
