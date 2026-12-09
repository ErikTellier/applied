// A brick's text laid out in its box (docs/specs/brick.md, Key functionality 1): a line break
// starts a line (docs/specs/text-editing.md, Key functionality 4), each line wrapped at word
// boundaries within the padding, the lines that do not fit cut, the last one ending in "…"; and
// the height a text needs to show every line. The lines are centred by whoever draws them; this
// says which lines, and how tall they stand. An ellipse's text (docs/specs/ellipse.md) lies in the
// rectangle inscribed in it, of the same centre, its box's sides divided by √2. And the box a
// brick that follows its text grows to, so the text never overflows it (docs/specs/note.md). And an
// arrow's label (docs/specs/arrow-text.md): its lines wrapped at LABEL_MAX_WIDTH, its box as wide
// as its longest line.
import {
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  TEXT_SIZES,
} from '@applied/contracts/brick';

/** The space between a brick's edge and its text, in board units. */
export const TEXT_PADDING = 12;

/** A line's height, as a share of the text's size (20 units for size M, 14). */
export const LINE_HEIGHT_RATIO = 20 / 14;

/**
 * The widest a brick grows to fit its text's lines, in board units; past it the text wraps and the
 * brick grows downward (docs/specs/note.md). A brick already wider keeps its width.
 */
export const FIT_MAX_WIDTH = 400;

/** The widest an arrow's label grows before it wraps, in board units (docs/specs/arrow-text.md). */
export const LABEL_MAX_WIDTH = 200;

// The most lines a label shows: its text's 500 characters, a word a line
const LABEL_MAX_LINES = 500;

/** Below this height on the screen, in pixels, a text is not drawn: a smudge, not a text. */
export const TEXT_MIN_PIXELS = 3;

const ELLIPSIS = '…';

// A line break, as a text field writes it (Enter)
const LINE_BREAK = '\n';

/**
 * Measure
 *
 * Usage:  the width of a string at a font size of 1 board unit (so `size × measure(s)` at `size`).
 */
export type Measure = (text: string) => number;

/**
 * TextLayout
 *
 * Usage:  a text ready to draw: its lines, its font size and line height, in board units.
 */
export interface TextLayout {
  lines: string[];
  fontSize: number;
  lineHeight: number;
}

/**
 * textBoxScale
 *
 * Args:    shape: a brick's shape
 * Returns: the share of the brick's sides its text's box takes, the same centre: 1 for a
 * rectangle, 1/√2 for an ellipse, 1/2 for a diamond (the largest rectangle of the same
 * proportions inscribed in each)
 */
export function textBoxScale(shape: number): number {
  return shape === SHAPE_ELLIPSE ? Math.SQRT1_2 : shape === SHAPE_DIAMOND ? 0.5 : 1;
}

/**
 * textSizeOf
 *
 * Args:    textSize: an index in TEXT_SIZES
 * Returns: the font size, in board units
 */
export function textSizeOf(textSize: number): number {
  return TEXT_SIZES[textSize] ?? TEXT_SIZES[1];
}

/**
 * readable
 *
 * Args:    textSize: an index in TEXT_SIZES; scale: screen pixels per board unit
 * Returns: whether a text of that size stands at least TEXT_MIN_PIXELS high on the screen
 */
export function readable(textSize: number, scale: number): boolean {
  return textSizeOf(textSize) * scale >= TEXT_MIN_PIXELS;
}

/**
 * layoutText
 *
 * Args:
 *   - text:          the brick's text
 *   - textSize:      its size, an index in TEXT_SIZES
 *   - width, height: the brick's size, in board units
 *   - measure:       the font's widths
 *   - shape:         the brick's shape (a rectangle when left out)
 *
 * Returns: the lines that fit within the padding, one at least, each no wider than the room (a
 * word wider than the room cut too); a line break starts a line, an empty line kept as a gap;
 * when some do not fit, the last line shown ends in "…". A text of spaces alone gives no line.
 */
export function layoutText(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  shape = 0,
): TextLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const box = textBoxScale(shape);
  const room = Math.max(width * box - 2 * TEXT_PADDING, 0) / fontSize;
  const most = Math.max(Math.floor((height * box - 2 * TEXT_PADDING) / lineHeight), 1);
  const lines = wrap(text, room, measure, most + 1);

  if (lines.length <= most) {
    return { lines, fontSize, lineHeight };
  }

  const shown = lines.slice(0, most);
  // The last line shown, there since lines outnumber most: the fallback is never taken
  /* v8 ignore next */
  const last = shown[most - 1] ?? '';
  shown[most - 1] = fit(last, room, measure, ELLIPSIS);

  return { lines: shown, fontSize, lineHeight };
}

/**
 * textHeight
 *
 * Args:    text, textSize: the brick's text and its size; width: the brick's width, in board
 *          units; measure: the font's widths; shape: the brick's (a rectangle when left out)
 * Returns: the height that shows every line of the text, in board units: its lines times the line
 * height plus the padding (for an ellipse, so much for its text's box), within MIN_BRICK_SIDE and
 * MAX_BRICK_SIDE
 */
export function textHeight(
  text: string,
  textSize: number,
  width: number,
  measure: Measure,
  shape = 0,
): number {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const box = textBoxScale(shape);
  const room = Math.max(width * box - 2 * TEXT_PADDING, 0) / fontSize;
  // No more lines than the largest brick holds, and one past
  const limit = Math.ceil(MAX_BRICK_SIDE / lineHeight) + 1;
  const needed = (wrap(text, room, measure, limit).length * lineHeight + 2 * TEXT_PADDING) / box;

  return Math.min(Math.max(Math.ceil(needed), MIN_BRICK_SIDE), MAX_BRICK_SIDE);
}

/**
 * fitBox
 *
 * Args:
 *   - text, textSize: the brick's text and its size
 *   - width, height:  the brick's size, in board units
 *   - measure:        the font's widths
 *   - shape:          the brick's (a rectangle when left out)
 *
 * Returns: the size of a brick that follows its text, never smaller than it is: as wide as the
 * text's longest line (its longest word for a note, which keeps its width), at most FIT_MAX_WIDTH
 * or the width it has, then as tall as the lines wrapped at that width; within MAX_BRICK_SIDE
 * Purpose: a text change, not a frame: each line is measured once
 */
export function fitBox(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
  shape = 0,
): { width: number; height: number } {
  const fontSize = textSizeOf(textSize);
  const box = textBoxScale(shape);
  const note = shape === SHAPE_NOTE;
  let longest = 0;

  for (const paragraph of text.split(LINE_BREAK)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    const pieces = note ? words : [words.join(' ')];

    for (const piece of pieces) {
      longest = Math.max(longest, measure(piece) * fontSize);
    }
  }

  // A hundredth of a unit over, so the line measured again fits the room it gave
  const wanted = longest > 0 ? Math.ceil((longest + 2 * TEXT_PADDING) / box + 0.01) : 0;
  const widest = Math.min(Math.max(FIT_MAX_WIDTH, width), MAX_BRICK_SIDE);
  const fitted = Math.max(width, Math.min(wanted, widest));

  return {
    width: fitted,
    height: Math.max(height, textHeight(text, textSize, fitted, measure, shape)),
  };
}

/**
 * LabelLayout
 *
 * Usage:  an arrow's label laid out: its lines, sizes, and its box (as wide as its longest line,
 * as tall as its lines), in board units.
 */
export interface LabelLayout extends TextLayout {
  width: number;
  height: number;
}

/**
 * layoutLabel
 *
 * Args:    text, textSize: the label's text and its size; measure: the font's widths
 * Returns: its lines wrapped at LABEL_MAX_WIDTH (a line break starts a line, a word wider cut with
 * "…") and its box; none, and a box of 0, for a text of spaces alone
 * Purpose: a label's change, not a frame: each line is measured once
 */
export function layoutLabel(text: string, textSize: number, measure: Measure): LabelLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const lines = wrap(text, LABEL_MAX_WIDTH / fontSize, measure, LABEL_MAX_LINES);
  const width = lines.reduce((widest, line) => Math.max(widest, measure(line) * fontSize), 0);

  return { lines, fontSize, lineHeight, width, height: lines.length * lineHeight };
}

// The text's lines in `room` (in font sizes): each paragraph wrapped at words, a word wider than
// the room cut with an ellipsis, an empty paragraph an empty line; `limit` lines at most. None
// for a text of spaces alone
function wrap(text: string, room: number, measure: Measure, limit: number): string[] {
  const lines: string[] = [];

  if (text.trim() === '') {
    return lines;
  }

  for (const paragraph of text.split(LINE_BREAK)) {
    const words = paragraph.split(/\s+/u).filter((word) => word.length > 0);
    let line = '';

    for (const word of words) {
      const joined = line ? `${line} ${word}` : word;

      if (measure(joined) <= room) {
        line = joined;
        continue;
      }

      if (line) {
        lines.push(line);
      }

      line = measure(word) <= room ? word : fit(word, room, measure, ELLIPSIS);

      if (lines.length >= limit) {
        return lines;
      }
    }

    lines.push(line);

    if (lines.length >= limit) {
      return lines;
    }
  }

  return lines;
}

// `text` and `end`, the text shortened (one character kept at least) until they fit in `room`
function fit(text: string, room: number, measure: Measure, end: string): string {
  const characters = Array.from(text);

  while (characters.length > 1 && measure(characters.join('') + end) > room) {
    characters.pop();
  }

  return characters.join('').trimEnd() + end;
}
