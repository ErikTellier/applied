// The box of a text whose lettering changes (docs/specs/typography.md, As built; docs/specs/
// inspector-looks.md, items 13, 14 and 17): its font, its line height, its letters' spacing, its case
// or its lines at most. A free text hugs its text again; a box that follows its text grows to hold it,
// and shrinks with it when it was as tall as its text needed, down to the height a click gives it.
import {
  SHAPE_CARD,
  SHAPE_FRAME,
  SHAPE_TEXT,
  textSizeCode,
  SHAPE_GRID,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { parseStyle } from '@applied/contracts/style-more';
import { CLICK_SIZES } from './click-sizes.js';
import { fitBox, fitFreeText, textHeight, type Measure } from './text-layout.js';

/**
 * ROUGH_WIDTHS
 *
 * Usage:  the letters' widths while the font is not there, which a small table is laid out with: a table with
 *         nothing written has its true height at once, as its rows are a line high whatever the font; one with
 *         words is put right once the font is there (grid-desk.ts).
 */
export const ROUGH_WIDTHS: Measure = (text) => text.length * 0.55;

/**
 * refitted
 *
 * Args:    before, after: a brick's, its lettering alone different; measure: the font's widths, once
 *          loaded
 * Returns: the sides that change with its lettering: none for a box sized by hand, for a frame nor a
 *          card, and before the font is loaded, a small table apart
 */
export function refitted(
  before: BrickFields,
  after: BrickFields,
  measure: Measure | undefined,
): { width?: number; height?: number } {
  const { text, shape, width, height } = after;

  // A small table is as tall as its rows, always: the font is not awaited
  if (shape === SHAPE_GRID) {
    const code = textSizeCode(after.textSize, after.textPx);
    const { font = 0, lineHeight = 0 } = after;
    const widths = measure ?? ROUGH_WIDTHS;
    return { height: textHeight(text, code, width, widths, shape, false, 0, font, lineHeight) };
  }

  if (!measure || shape === SHAPE_FRAME || shape === SHAPE_CARD) {
    return {};
  }

  const code = textSizeCode(after.textSize, after.textPx);
  const rich = after.rich === true;
  const look = after.look ?? 0;
  const font = after.font ?? 0;
  const line = after.lineHeight ?? 0;
  const style = parseStyle(after.styleMore);

  if (shape === SHAPE_TEXT) {
    return fitFreeText(text, code, width, after.handSized, measure, rich, font, line, style);
  }

  if (after.handSized) {
    return {};
  }

  const needed = textHeight(
    text,
    code,
    width,
    measure,
    shape,
    rich,
    look,
    before.font ?? 0,
    before.lineHeight ?? 0,
    parseStyle(before.styleMore),
  );
  // As tall as its text needed: it may shrink with it, not below a new box's height
  const made = CLICK_SIZES[shape]?.height ?? height;
  const least = height === needed ? Math.min(height, made) : height;
  const box = fitBox(text, code, width, least, measure, shape, rich, look, font, line, style);

  return {
    ...(box.width > width ? { width: box.width } : {}),
    ...(box.height === height ? {} : { height: box.height }),
  };
}
