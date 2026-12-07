// A seeded random sequence for the tests: many cases, the same at every run.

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
