// A brick's text as glyph instances (docs/specs/brick.md, Front): its laid-out lines
// (text-layout.ts), each centred on the brick or against its room's left or right edge
// (docs/specs/free-text.md), the capitals centred in each line's height, each
// glyph a quad of the font's atlas. Written once, when the text's cell is built; drawn
// instanced, one draw a cell and a size (board-glyphs.ts). A turned brick's text
// (docs/specs/rotation.md) is laid out unturned; each glyph carries the brick's centre and angle,
// and the vertex shader turns it about that centre.
import { lineStart, type TextLayout } from './text-layout.js';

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

/**
 * The floats of a glyph instance: x, y, width, height, u0, v0, u1, v1, the brick's rank, then the
 * brick's centre (x, y) and angle in turns, the glyph turned about that centre
 * (docs/specs/rotation.md). The u0 holds the text's colour too (docs/specs/diamond-and-colours.md):
 * COLOR_STEP times its index above the atlas's coordinate, which lies from 0 to 1.
 */
export const GLYPH_FLOATS = 12;

/** Where a glyph's rank lies in its instance; its brick's centre and angle follow it. */
export const GLYPH_RANK = 8;

/** The step of the colour in a glyph's u0. */
export const COLOR_STEP = 2;

/** Where a glyph's u0 lies in its instance. */
export const GLYPH_U0 = 4;

/**
 * TitleAnchor
 *
 * Usage:  a frame's title as the glyph shader grows it (docs/specs/text-sharpness.md): the corner
 *         it grows about (the frame's left, FRAME_TITLE_GAP above it), its size, an index in
 *         TEXT_SIZES, and the frame's width, past which its grown glyphs are not drawn.
 */
export interface TitleAnchor {
  x: number;
  y: number;
  textSize: number;
  width: number;
}

/**
 * titleTurn
 *
 * Args:    title: a frame's title
 * Returns: the value a title's glyphs carry in place of an angle: negative (an angle is not), its
 *          size and its frame's width packed, -(1 + size + 8 × width) (board-glyphs.ts)
 */
export function titleTurn(title: TitleAnchor): number {
  return -(1 + title.textSize + 8 * Math.round(Math.max(title.width, 0)));
}

/**
 * writeGlyphs
 *
 * Args:
 *   - out:      the floats the instances are appended to
 *   - layout:   the text's lines and sizes
 *   - centreX, centreY: the brick's centre, the lines centred on it, or aligned in the room around
 *     it
 *   - rank:     the brick's rank in the drawing order
 *   - font:     the font's glyphs
 *   - color:    the text's colour, an index in BRICK_COLORS, carried in each glyph's u0
 *   - angle:    how far the brick is turned about its centre, in turns (docs/specs/rotation.md)
 *   - title:    a frame's title: its glyphs carry its anchor, grown by the shader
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
  color = 0,
  angle = 0,
  title?: TitleAnchor,
): number {
  const { lines, fontSize, lineHeight } = layout;
  // The baseline of the first line: its capitals centred in its height (a frame's title moved
  // above its frame)
  let baseline =
    centreY +
    layout.offsetY -
    (lines.length * lineHeight) / 2 +
    (lineHeight + font.capHeight * fontSize) / 2;
  let written = 0;

  for (const line of lines) {
    const characters = Array.from(line);
    const width =
      characters.reduce((sum, c) => sum + (font.glyphOf(c)?.advance ?? 0), 0) * fontSize;
    let pen = lineStart(width, centreX, layout);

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
          glyph.u0 + color * COLOR_STEP,
          glyph.v0,
          glyph.u1,
          glyph.v1,
          rank,
          title ? title.x : centreX,
          title ? title.y : centreY,
          title ? titleTurn(title) : angle,
        );
        written += 1;
      }

      pen += glyph.advance * fontSize;
    }

    baseline += lineHeight;
  }

  return written;
}
