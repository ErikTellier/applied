// The values a box's sliders move (docs/specs/formulas-for-people.md, item 50; docs/specs/plots-and-algebra.md, item
// 13): its own for a value, and for a plot those its curves read, through the functions they call too. Pure.
import type { Variable } from '../api/variables.js';

/** The most sliders under a plot: more would hide the board. */
export const MOST_SLIDERS = 4;

const isGiven = (line: Variable): boolean =>
  line.kind === 'number' && line.formula === undefined && line.number !== undefined;

/**
 * slidersOf
 *
 * Args:    line: a box's; lines: the project's
 * Returns: the values given to move under it, the nearest first, MOST_SLIDERS at most; none for a line that is neither a
 *          value nor a plot
 */
export function slidersOf(line: Variable | undefined, lines: readonly Variable[]): Variable[] {
  if (!line) {
    return [];
  }

  if (isGiven(line)) {
    return [line];
  }

  // Told by its formula, not by what it shows: it stays one while a letter dragged leaves it nothing to draw
  if (!/^\s*plot(?:3d)?\(/u.test(line.formula ?? '')) {
    return [];
  }

  const byId = new Map(lines.map((one) => [one.id, one]));
  const seen = new Set([line.id]);
  const found: Variable[] = [];
  let next = line.reads ?? [];

  while (next.length > 0 && found.length < MOST_SLIDERS) {
    const after: number[] = [];

    for (const id of next) {
      const one = seen.has(id) ? undefined : byId.get(id);
      seen.add(id);

      if (one && isGiven(one)) {
        found.push(one);
      } else {
        after.push(...(one?.reads ?? []));
      }
    }

    next = after;
  }

  return found.slice(0, MOST_SLIDERS);
}
