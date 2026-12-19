// A formula set as on paper, as a rich text's line holds it (docs/specs/formulas-for-people.md, item 30):
// its letters and its rules, placed for a size of 1 by the formulas' engine on the server, the only one to lay
// a formula out. It is written in characters of Unicode's private use before the formula's own text, so that it goes
// wherever the text goes. The server writes it (crates/applied-contracts/src/set_formula.rs) and reads it as
// here; the shared fixtures (fixtures/set-formulas.json) hold both sides to the same places.

/** A letter: its character in the maths font, its pen's place on its baseline and its size, downward
 * positive. */
export interface SetLetter {
  code: string;
  x: number;
  y: number;
  size: number;
}

/** A rule: its left, its top, its width and its height. */
export interface SetRule {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * SetFormula
 *
 * Usage:  a formula set, for a size of 1: its width, how far over and under its first baseline it goes,
 *         its letters and its rules.
 */
export interface SetFormula {
  width: number;
  ascent: number;
  descent: number;
  letters: SetLetter[];
  rules: SetRule[];
}

/** The least a formula is drawn at to fit its room, as a share of its size; past that it is cut. */
export const SET_LEAST = 0.6;

// The first of the characters that stand for a number, and how many there are
const NUMBER = 0xe100;
const NUMBERS = 4096;
// The signs: a size, the pen moved, a rule
const SIZE = '\u{E020}';
const MOVE = '\u{E021}';
const RULE = '\u{E022}';
// How fine the places, the sizes and the rules' sides are
const PLACE = 100;
const SIZES = 1000;
const SIDE = 200;
// The room "…" takes at the end of a formula cut
const ELLIPSIS = 0.95;

/**
 * readSet
 *
 * Args:    text: what the server wrote of a formula set
 * Returns: the formula set; what cannot be read is left out
 */
export function readSet(text: string): SetFormula {
  const characters = Array.from(text);
  let at = 0;
  const next = (): number => {
    const value = (characters[at] ?? '').codePointAt(0) ?? 0;
    at += 1;
    return value >= NUMBER && value < NUMBER + NUMBERS ? value - NUMBER : 0;
  };
  const wide = next() * NUMBERS;
  const set: SetFormula = {
    width: (wide + next()) / PLACE,
    ascent: next() / PLACE,
    descent: next() / PLACE,
    letters: [],
    rules: [],
  };
  let x = 0;
  let y = 0;
  let size = 1;

  while (at < characters.length) {
    const sign = characters[at] ?? '';
    at += 1;

    if (sign === SIZE) {
      size = next() / SIZES;
    } else if (sign === MOVE) {
      x += next() - NUMBERS / 2;
      y += next() - NUMBERS / 2;
    } else if (sign === RULE) {
      const width = next() / SIDE;
      set.rules.push({ x: x / PLACE, y: y / PLACE, width, height: next() / SIDE });
    } else {
      set.letters.push({ code: sign, x: x / PLACE, y: y / PLACE, size });
      x += next();
    }
  }

  return set;
}

/**
 * fitSet
 *
 * Args:    set: a formula set; room: the width there is for it, as a share of its size
 * Returns: the share of its size it is drawn at, SET_LEAST at least, and the formula, cut with "…" when that
 *          is not enough (docs/specs/formulas-for-people.md, item 37)
 */
export function fitSet(set: SetFormula, room: number): { scale: number; set: SetFormula } {
  if (set.width <= room + 0.001) {
    return { scale: 1, set };
  }

  const scale = Math.max(room / set.width, SET_LEAST);
  const within = room / scale;

  if (set.width <= within + 0.001) {
    return { scale, set };
  }

  const end = Math.max(within - ELLIPSIS, 0);

  return {
    scale,
    set: {
      ...set,
      width: Math.max(within, ELLIPSIS),
      letters: [
        ...set.letters.filter((one) => one.x + 0.6 * one.size <= end),
        { code: '…', x: end, y: 0, size: 1 },
      ],
      rules: set.rules
        .filter((one) => one.x < end)
        .map((one) => ({ ...one, width: Math.min(one.width, end - one.x) })),
    },
  };
}
