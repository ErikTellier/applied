// A brick's text as glyph instances (docs/specs/brick.md, Front): its laid-out lines
// (text-layout.ts), each centred on the brick, the capitals centred in each line's height, each
// glyph a quad of the font's atlas. Written once, when the text's cell is built; drawn
// instanced, one draw a cell and a size (board-glyphs.ts).
import type { TextLayout } from './text-layout.js';

/**
 * Glyph
 *
 * Usage:  a character of the font, at a font size of 1: its advance, its quad's offset from the
 * pen on the baseline (y upward negative) and its size, its corners in the atlas (0 to 1). A
 * character with nothing to draw (a space) has a quad of size 0.
 */
export interface Glyph {
  advance: number;
  x: number;
  y: number;
  width: number;
  height: number;
  u0: number;
  v0: number;
  u1: number;
  v1: number;
}

/**
 * GlyphFont
 *
 * Usage:  what placing glyphs needs of a font: each character's glyph (undefined for one it
 * cannot draw), and the height of its capitals, at a font size of 1.
 */
export interface GlyphFont {
  glyphOf(character: string): Glyph | undefined;
  capHeight: number;
}

/** The floats of a glyph instance: x, y, width, height, u0, v0, u1, v1, the brick's rank. */
export const GLYPH_FLOATS = 9;

/**
 * writeGlyphs
 *
 * Args:
 *   - out:      the floats the instances are appended to
 *   - layout:   the text's lines and sizes
 *   - centreX, centreY: the brick's centre, the lines centred on it
 *   - rank:     the brick's rank in the drawing order
 *   - font:     the font's glyphs
 *
 * Returns: the glyphs written
 */
export function writeGlyphs(
  out: number[],
  layout: TextLayout,
  centreX: number,
  centreY: number,
  rank: number,
  font: GlyphFont,
): number {
  const { lines, fontSize, lineHeight } = layout;
  // The baseline of the first line: its capitals centred in its height
  let baseline =
    centreY - (lines.length * lineHeight) / 2 + (lineHeight + font.capHeight * fontSize) / 2;
  let written = 0;

  for (const line of lines) {
    const characters = Array.from(line);
    const width =
      characters.reduce((sum, c) => sum + (font.glyphOf(c)?.advance ?? 0), 0) * fontSize;
    let pen = centreX - width / 2;

    for (const character of characters) {
      const glyph = font.glyphOf(character);

      if (!glyph) {
        continue;
      }

      if (glyph.width > 0 && glyph.height > 0) {
        out.push(
          pen + glyph.x * fontSize,
          baseline + glyph.y * fontSize,
          glyph.width * fontSize,
          glyph.height * fontSize,
          glyph.u0,
          glyph.v0,
          glyph.u1,
          glyph.v1,
          rank,
        );
        written += 1;
      }

      pen += glyph.advance * fontSize;
    }

    baseline += lineHeight;
  }

  return written;
}
