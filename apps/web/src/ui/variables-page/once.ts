// What is calculated the first time it is asked for, then kept: the names a formula may read on a variables
// page and the list they are proposed from go over every line of the project, and only a formula typed or
// pointed at reads them. A slider let go changes the lines in the frame it is drawn in.

/**
 * once
 *
 * Args:    make: what calculates it
 * Returns: what gives it: calculated at the first call, the same after
 */
export function once<T>(make: () => T): () => T {
  let made: { value: T } | undefined;

  return () => (made ??= { value: make() }).value;
}
