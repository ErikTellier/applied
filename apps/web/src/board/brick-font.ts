// The bricks' font (docs/specs/brick.md, Front): Inter, each character drawn once on a canvas at
// GLYPH_PX and turned into a signed distance field (sdf.ts) on one atlas page, so the shader
// draws its outline sharp at any zoom and clean when small (board-glyphs.ts). A character is
// drawn in the first time a text needs it; the page goes to the GPU once a frame at most. Its
// widths measure the texts for their layout (text-layout.ts), its glyphs place them
// (text-glyphs.ts).
import { ImageSource, type TextureSource } from 'pixi.js';
import { signedDistanceField } from './sdf.js';
import type { Glyph, GlyphFont } from './text-glyphs.js';
import type { Measure } from './text-layout.js';

// The size a character is drawn at, in pixels, the margin around it, and the field's reach:
// the field holds SDF_RADIUS × (1 - SDF_CUTOFF) pixels outside the outline, within the margin
const GLYPH_PX = 32;
const MARGIN_PX = 6;
const SDF_RADIUS = 8;
const SDF_CUTOFF = 0.25;

// The atlas page, in pixels: some four hundred characters
const PAGE_PX = 1024;

const FONT = `${String(GLYPH_PX)}px Inter`;

/**
 * BrickFont
 *
 * Usage:  the font once ready: its widths at a font size of 1 board unit (kerning left out: a
 * fraction of a character a line at most, within the padding), its glyphs, and its atlas page,
 * a distance field in its red channel.
 */
export interface BrickFont extends GlyphFont {
  measure: Measure;
  atlas: TextureSource;
}

/**
 * installBrickFont
 *
 * Returns: once Inter is loaded, the font, its atlas empty until texts ask for characters
 */
export async function installBrickFont(): Promise<BrickFont> {
  await document.fonts.load(FONT);

  const page = document.createElement('canvas');
  page.width = PAGE_PX;
  page.height = PAGE_PX;
  const pageContext = page.getContext('2d', { willReadFrequently: true });
  const glyphCanvas = document.createElement('canvas');
  const glyphContext = glyphCanvas.getContext('2d', { willReadFrequently: true });

  if (!pageContext || !glyphContext) {
    throw new Error('No 2D context for the font.');
  }

  glyphContext.font = FONT;
  const capHeight = glyphContext.measureText('H').actualBoundingBoxAscent / GLYPH_PX;
  const atlas = new ImageSource({
    resource: page,
    // No mipmaps: averaging the field erodes the thin strokes; the shader samples a small glyph
    // at several points instead (board-glyphs.ts)
    scaleMode: 'linear',
    autoGenerateMipmaps: false,
  });
  const glyphs = new Map<string, Glyph | undefined>();
  const advances = new Map<string, number>();
  // The shelf being filled: its top, its height so far, and the next free x
  let shelfY = 0;
  let shelfHeight = 0;
  let shelfX = 0;

  const advanceOf = (character: string): number => {
    let advance = advances.get(character);

    if (advance === undefined) {
      glyphContext.font = FONT;
      advance = glyphContext.measureText(character).width / GLYPH_PX;
      advances.set(character, advance);
    }

    return advance;
  };

  // A character drawn, its field computed and laid on the page; undefined when the page is full
  const draw = (character: string): Glyph | undefined => {
    glyphContext.font = FONT;
    const metrics = glyphContext.measureText(character);
    const advance = metrics.width / GLYPH_PX;
    const left = Math.ceil(metrics.actualBoundingBoxLeft);
    const ascent = Math.ceil(metrics.actualBoundingBoxAscent);
    const width = Math.ceil(metrics.actualBoundingBoxRight) + left;
    const height = ascent + Math.ceil(metrics.actualBoundingBoxDescent);

    if (width <= 0 || height <= 0) {
      return { advance, x: 0, y: 0, width: 0, height: 0, u0: 0, v0: 0, u1: 0, v1: 0 };
    }

    const cellWidth = width + 2 * MARGIN_PX;
    const cellHeight = height + 2 * MARGIN_PX;

    if (shelfX + cellWidth > PAGE_PX) {
      shelfY += shelfHeight;
      shelfX = 0;
      shelfHeight = 0;
    }

    if (shelfY + cellHeight > PAGE_PX) {
      return undefined;
    }

    glyphCanvas.width = cellWidth;
    glyphCanvas.height = cellHeight;
    glyphContext.font = FONT;
    glyphContext.fillStyle = '#fff';
    glyphContext.fillText(character, MARGIN_PX + left, MARGIN_PX + ascent);
    const pixels = glyphContext.getImageData(0, 0, cellWidth, cellHeight).data;
    const coverage = new Uint8ClampedArray(cellWidth * cellHeight);

    for (let i = 0; i < coverage.length; i++) {
      coverage[i] = pixels[i * 4 + 3] ?? 0;
    }

    const field = signedDistanceField(coverage, cellWidth, cellHeight, SDF_RADIUS, SDF_CUTOFF);
    const image = pageContext.createImageData(cellWidth, cellHeight);

    for (let i = 0; i < field.length; i++) {
      const value = field[i] ?? 0;
      image.data[i * 4] = value;
      image.data[i * 4 + 1] = value;
      image.data[i * 4 + 2] = value;
      image.data[i * 4 + 3] = 255;
    }

    pageContext.putImageData(image, shelfX, shelfY);
    const glyph: Glyph = {
      advance,
      x: -(left + MARGIN_PX) / GLYPH_PX,
      y: -(ascent + MARGIN_PX) / GLYPH_PX,
      width: cellWidth / GLYPH_PX,
      height: cellHeight / GLYPH_PX,
      u0: shelfX / PAGE_PX,
      v0: shelfY / PAGE_PX,
      u1: (shelfX + cellWidth) / PAGE_PX,
      v1: (shelfY + cellHeight) / PAGE_PX,
    };
    shelfX += cellWidth;
    shelfHeight = Math.max(shelfHeight, cellHeight);
    // Uploaded at the next frame drawn, once however many characters came in
    atlas.update();

    return glyph;
  };

  return {
    capHeight,
    atlas,
    measure: (text) => {
      let width = 0;

      for (const character of text) {
        width += advanceOf(character);
      }

      return width;
    },
    glyphOf: (character) => {
      if (!glyphs.has(character)) {
        glyphs.set(character, draw(character));
      }

      return glyphs.get(character);
    },
  };
}
