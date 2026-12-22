// Typing inside a formula set as on paper (docs/specs/plots-and-algebra.md, item 34): where the caret of the line
// typed stands in its drawing, where a key takes it there, and what the keys that make a shape write. The text stays
// the only model: a shape is what the engine draws of it ("1/" is a fraction with an empty box), so typing fast, the
// clipboard, the undo and the pointing are those of the line. Kept apart from React, so that it is tested alone.
import type { Spot } from '../../api/lines.js';
import { masked } from '../../board/formula-pieces.js';

/**
 * CaretPlace
 *
 * Usage:  where the caret stands in the drawing, for a size of 1, from its left and its first baseline: x, the
 *         top and the height of what it is beside; hole: the empty box it fills, when it is in one.
 */
export interface CaretPlace {
  x: number;
  top: number;
  height: number;
  hole?: Spot;
}

const OPENS = '([';
const CLOSES = ')]';
// Where a term ends, outside any bracket: what is before belongs to another one
const BETWEEN = /[\s=+\-−*×·;<>≤≥]/u;
// What may follow a bracket closed by itself: before a name or a number, it opens on what is there
const ROOM = /^(?:$|[\s+\-−*×·/÷^=;<>≤≥)\]])/u;
// Two places nearer than this are the same one to the eye
const SAME = 0.01;

// The room between a whole term and the caret after it, which tells it from the one in its last part
const AFTER = 0.08;
// The same past a bracket or the end of a root, which are drawn there but are no part
const PAST_CLOSE = 0.3;

const endOf = ([x, , width]: Spot): number => x + width;

// Where what fills an empty box is typed; undefined for a part that is none. A box in brackets the drawing does not
// show ("x^()") is at both of them
function holeAt(text: string, [, , , , start, end]: Spot): number | undefined {
  if (start === end) {
    return start;
  }

  return /^[([]\s*[)\]]$/u.test(text.slice(start, end)) ? start + 1 : undefined;
}

/**
 * holesOf
 *
 * Args:    typed: a formula; spots: the parts of its drawing
 * Returns: where each of its empty boxes is filled, in order
 */
export const holesOf = (typed: string, spots: readonly Spot[]): number[] => {
  const text = masked(typed);
  return spots.flatMap((spot) => holeAt(text, spot) ?? []).sort((a, b) => a - b);
};

// The parts between two places of the text, as one: undefined for none
function around(spots: readonly Spot[], from: number, to: number): CaretPlace | undefined {
  const parts = spots.filter(([, , , , start, end]) => start >= from && end <= to);

  if (parts.length === 0) {
    return undefined;
  }

  const top = Math.min(...parts.map(([, y]) => y));
  const height = Math.max(...parts.map(([, y, , tall]) => y + tall)) - top;
  const last = parts.reduce((best, one) => (endOf(one) > endOf(best) ? one : best));
  // A term of one height has no part to go out of
  const shape = height > last[3] + 0.3 || top < last[1] - 0.3;
  return {
    x: endOf(last) + (shape ? AFTER : 0),
    top: shape ? top : last[1],
    height: shape ? height : last[3],
  };
}

// Where the term that ends at `caret` starts: back to a sign between two terms, or the bracket around it
function termStart(text: string, caret: number): number {
  let depth = 0;
  let at = caret;

  // The spaces after it are not a term's
  while (at > 0 && /\s/u.test(text[at - 1] ?? '')) {
    at -= 1;
  }

  while (at > 0) {
    const c = text[at - 1] ?? '';

    if (CLOSES.includes(c)) {
      depth += 1;
    } else if (OPENS.includes(c)) {
      if (depth === 0) {
        break;
      }

      depth -= 1;
    } else if (depth === 0 && BETWEEN.test(c)) {
      break;
    }

    at -= 1;
  }

  return at;
}

const smallest = (spots: readonly Spot[]): Spot | undefined =>
  spots.reduce<Spot | undefined>(
    (best, one) => (best && best[2] * best[3] <= one[2] * one[3] ? best : one),
    undefined,
  );

/**
 * caretPlace
 *
 * Args:    typed: what is; spots: the parts of its drawing; caret: where the caret is in it
 * Returns: where it stands in the drawing: in the empty box there, else beside the part it touches, else after the
 *          whole term it follows (past a space or a bracket, "1/2 " is after the fraction and no longer under its
 *          line); undefined for a drawing without parts
 */
export function caretPlace(
  typed: string,
  spots: readonly Spot[],
  caret: number,
): CaretPlace | undefined {
  const text = masked(typed);
  const at = Math.min(caret, text.length);
  const hole = spots.find((spot) => {
    const place = holeAt(text, spot);
    return (
      place !== undefined && text.slice(Math.min(at, place), Math.max(at, place)).trim() === ''
    );
  });

  if (hole) {
    return { x: hole[0] + hole[2] / 2, top: hole[1], height: hole[3], hole };
  }

  const before = (spot: Spot | undefined): CaretPlace | undefined =>
    spot && { x: spot[0], top: spot[1], height: spot[3] };
  const starts = smallest(spots.filter(([, , , , start]) => start === at));
  const last = text[at - 1] ?? '';

  if (/[\s)\]]/u.test(last)) {
    const after = around(spots, termStart(text, at), at);
    // Between two terms, the one that comes: it is what a letter typed there touches
    const past =
      after &&
      CLOSES.includes(last) &&
      after.x === Math.max(...spots.filter(([, , , , , end]) => end <= at).map(endOf))
        ? { ...after, x: after.x + PAST_CLOSE }
        : after;
    return (/\s/u.test(last) ? before(starts) : undefined) ?? past ?? nearest(spots, at);
  }

  const ends = smallest(spots.filter(([, , , , , end]) => end === at));

  if (ends && !BETWEEN.test(last)) {
    return { x: endOf(ends), top: ends[1], height: ends[3] };
  }

  if (starts) {
    return before(starts);
  }

  const within = smallest(spots.filter(([, , , , start, end]) => start < at && at < end));

  if (within) {
    const [x, top, width, height, start, end] = within;
    return { x: x + (width * (at - start)) / (end - start), top, height };
  }

  return ends ? { x: endOf(ends), top: ends[1], height: ends[3] } : nearest(spots, at);
}

// A place no part of the drawing has ("sq|rt("): before the next part, else after the last
function nearest(spots: readonly Spot[], at: number): CaretPlace | undefined {
  const next = spots
    .filter(([, , , , start]) => start >= at)
    .reduce<Spot | undefined>((best, one) => (best && best[4] <= one[4] ? best : one), undefined);

  return next ? { x: next[0], top: next[1], height: next[3] } : around(spots, 0, Infinity);
}

const same = (a: CaretPlace | undefined, b: CaretPlace | undefined): boolean =>
  a !== undefined &&
  b !== undefined &&
  Math.abs(a.x - b.x) < SAME &&
  Math.abs(a.top - b.top) < SAME &&
  Math.abs(a.height - b.height) < SAME;

/**
 * stepIn
 *
 * Args:    typed, spots, caret: as for caretPlace; way: which arrow key
 * Returns: where the caret goes: to the next place the eye tells from this one, as the brackets a fraction does not
 *          show have none; undefined when there is none that way
 */
export function stepIn(
  typed: string,
  spots: readonly Spot[],
  caret: number,
  way: 'left' | 'right',
): number | undefined {
  const from = caretPlace(typed, spots, caret);
  const step = way === 'left' ? -1 : 1;

  for (let at = caret + step; at >= 0 && at <= typed.length; at += step) {
    if (!same(from, caretPlace(typed, spots, at))) {
      return at;
    }
  }

  return undefined;
}

/**
 * leaves
 *
 * Args:    typed, spots, caret: as for caretPlace
 * Returns: whether the caret, at the end, is still in a part of a shape ("1/2", "x^2"): → then goes out of it, which
 *          a space writes
 */
export function leaves(typed: string, spots: readonly Spot[], caret: number): boolean {
  const place = caretPlace(typed, spots, caret);
  return (
    caret === typed.length &&
    place !== undefined &&
    place.hole === undefined &&
    !same(place, caretPlace(`${typed} `, spots, caret + 1))
  );
}

// How far to the side a part may be for ↑ or ↓ to reach it, in letters
const REACH = 1.5;

/**
 * overOrUnder
 *
 * Args:    typed, spots, caret: as for caretPlace; way: which arrow key
 * Returns: where the caret goes in the part over or under it, from a denominator to its numerator; undefined when
 *          there is none near
 */
export function overOrUnder(
  typed: string,
  spots: readonly Spot[],
  caret: number,
  way: 'up' | 'down',
): number | undefined {
  const from = caretPlace(typed, spots, caret);

  if (!from) {
    return undefined;
  }

  let best: { far: number; at: number } | undefined;

  for (const [x, y, width, height, start, end] of spots) {
    const away = way === 'up' ? from.top - (y + height) : y - (from.top + from.height);
    const aside = Math.max(x - from.x, 0, from.x - x - width);

    // Parts side by side on one line overlap in height
    if (away > -0.1 && aside < REACH) {
      const far = Math.max(away, 0) + aside;

      if (!best || far < best.far) {
        best = { far, at: from.x > x + width / 2 ? end : start };
      }
    }
  }

  return best?.at;
}

// What a value is missing between: a sign or a bracket that waits for one, and one that ends it
const WAITS = /(?:[([;/^*·×+\-−=<>≤≥≠]|\.\.)\s*$/u;
const ENDS = /^(?:$|[)\];/^*·×]|\.\.)/u;

/**
 * besideHole
 *
 * Args:    typed: what is; caret: where the caret is; back: Shift+Tab
 * Returns: where the next empty box is, or the one before; undefined for none that way. Read from the text, not from its
 *          drawing: Tab pressed at once after a letter comes before the drawing of it
 */
export function besideHole(typed: string, caret: number, back: boolean): number | undefined {
  const text = masked(typed);
  const step = back ? -1 : 1;

  for (let at = caret + step; at >= 0 && at <= text.length; at += step) {
    if (ENDS.test(text.slice(at)) && WAITS.test(text.slice(0, at))) {
      return at;
    }
  }

  return undefined;
}

/**
 * outOf
 *
 * Args:    typed: what is; caret: where the caret is
 * Returns: the place after the bracket the caret is in, once it holds something: Tab goes out of it; undefined
 *          outside of any
 */
export function outOf(typed: string, caret: number): number | undefined {
  const text = masked(typed);
  let depth = 0;

  for (let at = caret; at < text.length; at += 1) {
    const c = text[at] ?? '';

    if (OPENS.includes(c)) {
      depth += 1;
    } else if (CLOSES.includes(c)) {
      if (depth === 0) {
        return OPENS.includes(text[at - 1] ?? '') ? undefined : at + 1;
      }

      depth -= 1;
    }
  }

  return undefined;
}

/** What a key writes: a text in place of a part of the line, and where the caret goes then. */
export interface Written {
  start: number;
  end: number;
  text: string;
  caret: number;
}

const balanced = (text: string, open: string, close: string): boolean =>
  text.split(open).length === text.split(close).length;

/**
 * shapeKey
 *
 * Args:    typed: a formula; start, end: what is selected in it, or the caret twice; key: the key pressed
 * Returns: what the key writes when it makes, closes or takes away a shape; undefined for a key that only types:
 *          - "(" and "[" come with the one that closes them; around what is selected, when something is;
 *          - ")" and "]" go over the one already there;
 *          - "/" and "^" on what is selected take all of it, in brackets the drawing does not show;
 *          - Backspace between two brackets takes both away
 */
export function shapeKey(
  typed: string,
  start: number,
  end: number,
  key: string,
): Written | undefined {
  const text = masked(typed);
  const kind = OPENS.indexOf(key);
  const selected = typed.slice(start, end);

  // The name before "=" is not a part of the formula
  if (start < text.indexOf('=')) {
    return undefined;
  }

  if (kind >= 0 && key.length === 1) {
    const close = CLOSES.charAt(kind);

    if (selected !== '') {
      const whole = key + selected + close;
      return { start, end, text: whole, caret: start + whole.length };
    }

    return ROOM.test(text.slice(start)) && balanced(text, key, close)
      ? { start, end, text: key + close, caret: start + 1 }
      : undefined;
  }

  if ((key === '/' || key === '^') && selected.trim() !== '') {
    const whole = selected.trim();
    const alone = /^[\p{L}\p{N}_.\u2060-\u2064\u206F]+$/u.test(whole);
    const put = (alone ? whole : `(${whole})`) + key;
    return { start, end, text: put, caret: start + put.length };
  }

  if (start !== end) {
    return undefined;
  }

  const closes = CLOSES.indexOf(key);

  if (closes >= 0 && key.length === 1) {
    return text[start] === key && balanced(text, OPENS.charAt(closes), key)
      ? { start, end: start + 1, text: key, caret: start + 1 }
      : undefined;
  }

  const open = OPENS.indexOf(text[start - 1] ?? ' ');
  return key === 'Backspace' && open >= 0 && text[start] === CLOSES.charAt(open)
    ? { start: start - 1, end: start + 1, text: '', caret: start - 1 }
    : undefined;
}

// What an empty box is, by what stands before it in the line
const BOXES: readonly (readonly [RegExp, string])[] = [
  [/\/\s*\(?\s*$/u, 'Denominator'],
  [/\^\s*\(?\s*$/u, 'Power'],
  [/(?:sqrt|√)\s*\(\s*$/u, 'Under the root'],
  [/(?:int|∫)\s*\(\s*$/u, 'What is integrated'],
  [/(?:sum|product|∑|∏)\s*\(\s*$/u, 'What is added up'],
  [/lim\s*\(\s*$/u, 'What goes to the limit'],
];

/**
 * boxWords
 *
 * Args:    typed: what is; place: where the caret stands in its drawing
 * Returns: the empty box it is in, said to a screen reader; undefined when it is in none
 */
export function boxWords(typed: string, place: CaretPlace | undefined): string | undefined {
  if (!place?.hole) {
    return undefined;
  }

  const before = masked(typed).slice(0, place.hole[4]);
  return `${BOXES.find(([sign]) => sign.test(before))?.[1] ?? 'Box'}, empty`;
}
