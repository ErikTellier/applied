// The bricks' font (docs/specs/brick.md, Front): each character drawn once on a canvas at GLYPH_PX and
// turned into a signed distance field (sdf.ts) on an atlas page, so the shader draws its outline
// sharp at any zoom and clean when small (board-glyphs.ts). A character is drawn in the first time
// a text needs it. Its widths measure the texts for their layout (text-layout.ts), its glyphs place
// them (text-glyphs.ts). The faces are four families in four weights, upright or italic
// (docs/specs/typography.md, text-faces.ts): their glyphs share the atlas's pages (glyph-pages.ts),
// keyed by face and character, a face's drawn only once a text uses it and its font is loaded
// (face-loads.ts); the glyphs of a page
// emptied for others are drawn again when a text next needs them. A solid patch on every page lets
// a divider be drawn as a glyph stretched across its line.
import { FaceLoads } from './face-loads.js';
import { GlyphAtlas } from './glyph-atlas.js';
import { GlyphPages, PAGE_PX } from './glyph-pages.js';
import { signedDistanceField } from './sdf.js';
import { PAGE_STEP, type Glyph, type GlyphFont } from './text-glyphs.js';
import type { Measure } from './text-layout.js';
import { loadMathFont } from './math-font.js';
import { plotCode, surfaceCode } from './plot-code.js';
import {
  centredByMetrics,
  drawnFace,
  FACE_COUNT,
  faceFont,
  MATH_FACE,
  PLOT_FACE,
  SURFACE_FACE,
  thinningOf,
} from './text-faces.js';

// The size a character is drawn at, in pixels, the margin around it, and the field's reach:
// the field holds SDF_RADIUS × (1 - SDF_CUTOFF) pixels outside the outline, within the margin
const GLYPH_PX = 32;
const MARGIN_PX = 6;
const SDF_RADIUS = 8;
const SDF_CUTOFF = 0.25;

const FONT = faceFont(0, GLYPH_PX);

// The texts' faces, and the formulas'
const FACES = FACE_COUNT + 1;

// The solid patch's side on the page, in pixels: a square filled, whose middle samples inside
const SOLID_PX = 24;
const SOLID_CELL = SOLID_PX + 2 * MARGIN_PX;

// The size a face's ascent and descent are read at, in pixels: large, so their rounding is small
const METRICS_PX = 1_000;

// A glyph and the page its field lies on
interface PagedGlyph extends Glyph {
  page: number;
}

/**
 * BrickFont
 *
 * Usage:  the font once Inter 400 is ready: its widths at a font size of 1 board unit (kerning left
 * out: a fraction of a character a line at most, within the padding), its glyphs, their pages and
 * the atlas of those pages, a distance field in its red channel. A text whose face is not loaded
 * yet measures 0 and has no glyphs, its face noted in `faces.missing`: it is drawn once it is
 * loaded, and no width is saved before `faces.complete`.
 */
export interface BrickFont extends GlyphFont {
  measure: Measure;
  atlas: GlyphAtlas;
  pages: GlyphPages;
  faces: FaceLoads;
}

/**
 * installBrickFont
 *
 * Returns: once Inter 400 is loaded, the font, its atlas empty until texts ask for characters; the other
 *          faces load as texts ask for them, or all at faces.askAll()
 */
export async function installBrickFont(): Promise<BrickFont> {
  // Inter 400 alone: nearly every text is in it, and it centres the lines of most faces
  const faces = new FaceLoads((face) =>
    face === MATH_FACE
      ? loadMathFont()
      : face === PLOT_FACE
        ? plotCode.ask()
        : face === SURFACE_FACE
          ? surfaceCode.ask()
          : document.fonts.load(faceFont(face, GLYPH_PX)),
  );
  await faces.ask(0);

  const glyphCanvas = document.createElement('canvas');
  const glyphContext = glyphCanvas.getContext('2d', { willReadFrequently: true });

  if (!glyphContext) {
    throw new Error('No 2D context for the font.');
  }

  glyphContext.font = FONT;
  const capHeight = glyphContext.measureText('H').actualBoundingBoxAscent / GLYPH_PX;
  // A face's glyphs and advances, by character; a face drawn by another has that one's
  const glyphs = Array.from({ length: FACES }, () => new Map<string, PagedGlyph>());
  const advances = Array.from({ length: FACES }, () => new Map<string, number>());
  // How far below a line's middle each face's baseline lies, twice, once asked
  const centrings: (number | undefined)[] = Array.from({ length: FACES }, () => undefined);
  // The face that draws each, read at each character rather than worked out
  const drawnBy = Uint8Array.from({ length: FACES }, (_, face) => drawnFace(face));

  // The solid patch: a square filled, its middle quarter read as the inside
  const solidCoverage = new Uint8ClampedArray(SOLID_CELL * SOLID_CELL);

  for (let y = MARGIN_PX; y < MARGIN_PX + SOLID_PX; y++) {
    solidCoverage.fill(255, y * SOLID_CELL + MARGIN_PX, y * SOLID_CELL + MARGIN_PX + SOLID_PX);
  }

  const pages = new GlyphPages(
    {
      field: signedDistanceField(solidCoverage, SOLID_CELL, SOLID_CELL, SDF_RADIUS, SDF_CUTOFF),
      side: SOLID_CELL,
    },
    (page) => {
      for (const known of glyphs) {
        for (const [character, glyph] of known) {
          if (glyph.page === page && glyph.width > 0) {
            known.delete(character);
          }
        }
      }
    },
  );
  const atlas = new GlyphAtlas(pages);
  const middle = (MARGIN_PX + SOLID_PX / 2) / PAGE_PX;
  const solid = {
    u0: middle - 2 / PAGE_PX,
    v0: middle - 2 / PAGE_PX,
    u1: middle + 2 / PAGE_PX,
    v1: middle + 2 / PAGE_PX,
  };

  const advanceOf = (character: string, face: number): number => {
    // Never measured in a fallback font
    if (!faces.has(face)) {
      return 0;
    }

    const known = advances[drawnBy[face] ?? 0];
    let advance = known?.get(character);

    if (advance === undefined) {
      glyphContext.font = faceFont(face, GLYPH_PX);
      advance = glyphContext.measureText(character).width / GLYPH_PX;
      known?.set(character, advance);
    }

    return advance;
  };

  // A character drawn in a face, its field computed and laid on a page; undefined when no page
  // has room for it
  const draw = (character: string, face: number): PagedGlyph | undefined => {
    const font = faceFont(face, GLYPH_PX);
    glyphContext.font = font;
    const metrics = glyphContext.measureText(character);
    const advance = metrics.width / GLYPH_PX;
    const left = Math.ceil(metrics.actualBoundingBoxLeft);
    const ascent = Math.ceil(metrics.actualBoundingBoxAscent);
    const width = Math.ceil(metrics.actualBoundingBoxRight) + left;
    const height = ascent + Math.ceil(metrics.actualBoundingBoxDescent);

    if (width <= 0 || height <= 0) {
      return { advance, x: 0, y: 0, width: 0, height: 0, u0: 0, v0: 0, u1: 0, v1: 0, page: 0 };
    }

    const cellWidth = width + 2 * MARGIN_PX;
    const cellHeight = height + 2 * MARGIN_PX;

    glyphCanvas.width = cellWidth;
    glyphCanvas.height = cellHeight;
    glyphContext.font = font;
    glyphContext.fillStyle = '#fff';
    glyphContext.fillText(character, MARGIN_PX + left, MARGIN_PX + ascent);
    const pixels = glyphContext.getImageData(0, 0, cellWidth, cellHeight).data;
    const coverage = new Uint8ClampedArray(cellWidth * cellHeight);

    for (let i = 0; i < coverage.length; i++) {
      coverage[i] = pixels[i * 4 + 3] ?? 0;
    }

    // A thin face's outline a little inside its own, as dark as the browser's (text-faces.ts)
    const cutoff = SDF_CUTOFF + thinningOf(face) / SDF_RADIUS;
    const field = signedDistanceField(coverage, cellWidth, cellHeight, SDF_RADIUS, cutoff);
    const cell = pages.place(field, cellWidth, cellHeight);

    if (!cell) {
      return undefined;
    }

    const glyph: PagedGlyph = {
      advance,
      x: -(left + MARGIN_PX) / GLYPH_PX,
      y: -(ascent + MARGIN_PX) / GLYPH_PX,
      width: cellWidth / GLYPH_PX,
      height: cellHeight / GLYPH_PX,
      u0: cell.x / PAGE_PX,
      // Its page in whole steps above the page's coordinate, as the shader reads it
      v0: cell.y / PAGE_PX + cell.page * PAGE_STEP,
      u1: (cell.x + cellWidth) / PAGE_PX,
      v1: (cell.y + cellHeight) / PAGE_PX,
      page: cell.page,
    };
    atlas.changed();

    return glyph;
  };

  // Where a face's lines lie about their middle: on Inter's capitals, or on its own ascent and
  // descent as the browser centres them (text-faces.ts, centredByMetrics)
  const centringOf = (face: number): number => {
    if (!centredByMetrics(face) || !faces.has(face)) {
      return capHeight;
    }

    let centring = centrings[face];

    if (centring === undefined) {
      glyphContext.font = faceFont(face, METRICS_PX);
      const metrics = glyphContext.measureText('H');
      centring = (metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / METRICS_PX;
      centrings[face] = centring;
    }

    return centring;
  };

  return {
    capHeight,
    centringOf,
    atlas,
    pages,
    faces,
    solid,
    measure: (text, face = 0) => {
      let width = 0;

      for (const character of text) {
        width += advanceOf(character, face);
      }

      return width;
    },
    glyphOf: (character, face = 0) => {
      if (!faces.has(face)) {
        return undefined;
      }

      const drawn = drawnBy[face] ?? 0;
      const known = glyphs[drawn];
      let glyph = known?.get(character);

      if (!glyph) {
        glyph = draw(character, drawn);

        // One that found no room is asked again: a page may be free later
        if (glyph) {
          known?.set(character, glyph);
        }
      }

      if (glyph && glyph.width > 0) {
        pages.use(glyph.page);
      }

      return glyph;
    },
  };
}
