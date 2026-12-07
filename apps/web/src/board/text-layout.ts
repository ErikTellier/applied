// A brick's text laid out in its box (docs/specs/brick.md, Key functionality 1): wrapped at word
// boundaries within the padding, the lines that do not fit cut, the last one ending in "…". The
// lines are centred by whoever draws them; this says which lines, and how tall they stand.
import { TEXT_SIZES } from '@applied/contracts/brick';

/** The space between a brick's edge and its text, in board units. */
export const TEXT_PADDING = 12;

/** A line's height, as a share of the text's size (20 units for size M, 14). */
export const LINE_HEIGHT_RATIO = 20 / 14;

/** Below this height on the screen, in pixels, a text is not drawn: a smudge, not a text. */
export const TEXT_MIN_PIXELS = 3;

const ELLIPSIS = '…';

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
 *
 * Returns: the lines that fit within the padding, one at least, each no wider than the room (a
 * word wider than the room cut too); when some do not fit, the last line shown ends in "…".
 * An empty text gives no line.
 */
export function layoutText(
  text: string,
  textSize: number,
  width: number,
  height: number,
  measure: Measure,
): TextLayout {
  const fontSize = textSizeOf(textSize);
  const lineHeight = fontSize * LINE_HEIGHT_RATIO;
  const room = Math.max(width - 2 * TEXT_PADDING, 0) / fontSize;
  const most = Math.max(Math.floor((height - 2 * TEXT_PADDING) / lineHeight), 1);
  const words = text.split(/\s+/u).filter((word) => word.length > 0);
  const lines: string[] = [];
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

    if (lines.length > most) {
      break;
    }
  }

  if (line) {
    lines.push(line);
  }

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

// `text` and `end`, the text shortened (one character kept at least) until they fit in `room`
function fit(text: string, room: number, measure: Measure, end: string): string {
  const characters = Array.from(text);

  while (characters.length > 1 && measure(characters.join('') + end) > room) {
    characters.pop();
  }

  return characters.join('').trimEnd() + end;
}
