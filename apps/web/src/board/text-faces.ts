// The faces a text is drawn in (docs/specs/typography.md): four families, four weights, upright or
// italic. A face is five bits: a brick's font (its family in bits 0-1 and its weight in bits 2-3,
// fontOf in the contracts) and a bit for italic, so the glyph atlas, the measures and the HTML
// texts key their work by it; a plain text of before is face 0, Inter 400. A face with no font of
// its own is drawn by the nearest weight of its family: the italics are in 400 and 700 alone, and
// Caveat, a hand, in 400 and 700, with no italic. The server has the same table (lettering.rs);
// both are checked against packages/contracts/fixtures/faces.json.
import {
  FONT_FAMILIES,
  FONT_WEIGHTS,
  fontFamily,
  fontOf,
  fontWeight,
} from '@applied/contracts/brick';

/** A face's bit for italic, above its font's. */
export const FACE_ITALIC = 16;

/** How many faces there are, those drawn by another included: 4 families × 4 weights × 2. */
export const FACE_COUNT = 32;

/** The face of the formulas set as on paper (docs/specs/formulas-for-people.md, item 30), past those a text
 * may be in: its font is loaded with the first formula alone (math-font.ts). */
export const MATH_FACE = 32;

/** No face: what a plot's text asks for while its code is not there (plot-code.ts), so that it waits for it and is
 * drawn again as one whose font is loading. */
export const PLOT_FACE = 33;

/** The same, for a surface's. */
export const SURFACE_FACE = 34;

/** The maths font's family, as a page names it. */
export const MATH_FAMILY = 'STIX Two Math';

// The weights' and the families' indexes the rules below name (FONT_WEIGHTS, FONT_FAMILIES)
const REGULAR = 0;
const MEDIUM = 1;
const SEMIBOLD = 2;
const BOLD = 3;
const SERIF = 1;
const MONO = 2;
const HAND = 3;

/**
 * drawnFace
 *
 * Args:    face: a face
 * Returns: the face that draws it: itself, or the nearest weight its family has
 */
export function drawnFace(face: number): number {
  if (face >= MATH_FACE) {
    return face;
  }

  const family = fontFamily(face);
  const weight = fontWeight(face);
  const italic = family === HAND ? 0 : face & FACE_ITALIC;

  if (italic === 0 && family !== HAND) {
    return face & 15;
  }

  return fontOf(family, weight >= SEMIBOLD ? BOLD : REGULAR) | italic;
}

/** The faces that have a font of their own, each loaded before a text is measured. */
export const DRAWN_FACES: readonly number[] = Array.from(
  { length: FACE_COUNT },
  (_, face) => face,
).filter((face) => drawnFace(face) === face);

/**
 * faceOf
 *
 * Args:    bold, italic, mono: a line's styles; font: its brick's font (0, Inter 400, when left out)
 * Returns: the face that draws it: bold in 700 whatever the text's weight, mono in JetBrains Mono at
 *          that weight, italic in its family's italic
 */
export function faceOf(bold: boolean, italic: boolean, mono: boolean, font = 0): number {
  const family = mono ? MONO : fontFamily(font);
  const weight = bold ? BOLD : fontWeight(font);

  return drawnFace(fontOf(family, weight) | (italic ? FACE_ITALIC : 0));
}

/**
 * mediumOf
 *
 * Args:    font: a brick's font; italic: whether it is slanted
 * Returns: the face of its family in 500
 */
export const mediumOf = (font: number, italic: boolean): number =>
  faceOf(false, italic, false, fontOf(fontFamily(font), MEDIUM));

/**
 * faceFamily
 *
 * Args:    face: a face
 * Returns: its family, as CSS names it
 */
export function faceFamily(face: number): string {
  if (face === MATH_FACE) {
    return `"${MATH_FAMILY}"`;
  }

  const family = fontFamily(face);

  return family === 0 ? 'Inter' : `"${FONT_FAMILIES[family] ?? 'Inter'}"`;
}

/**
 * faceWeight
 *
 * Args:    face: a face
 * Returns: the weight that draws it, as CSS numbers it
 */
export function faceWeight(face: number): number {
  return face === MATH_FACE ? 400 : (FONT_WEIGHTS[fontWeight(drawnFace(face))] ?? 400);
}

/**
 * faceFont
 *
 * Args:    face: a face; px: a size in pixels; line: its lines' height in pixels, left to the browser
 *          when not given
 * Returns: the CSS font of that face at that size, as a canvas or an element takes it
 */
export function faceFont(face: number, px: number, line?: number): string {
  const style = (drawnFace(face) & FACE_ITALIC) === 0 ? '' : 'italic ';
  const height = line === undefined ? '' : ` / ${String(line)}px`;

  return `${style}${String(faceWeight(face))} ${String(px)}px${height} ${faceFamily(face)}`;
}

/**
 * centredByMetrics
 *
 * Args:    face: a face
 * Returns: whether its lines are centred as the browser centres them, on its ascent and descent, rather
 *          than on Inter's capitals: the serif and the hand, whose capitals are lower than Inter's. Inter
 *          and JetBrains Mono, whose capitals lie where their ascent and descent put them, keep the rule
 *          every text of before was drawn by
 */
export function centredByMetrics(face: number): boolean {
  if (face === MATH_FACE) {
    return false;
  }

  const family = fontFamily(face);

  return family === SERIF || family === HAND;
}

/**
 * thinningOf
 *
 * Args:    face: a face
 * Returns: how far inside its outline its distance field draws it, in pixels of the atlas
 * Purpose: the GPU draws a small text darker than the browser, the more so the thinner its strokes
 *          (board-glyphs.ts widens them for thin stems to show). These bring the thin faces to the
 *          gap Inter has, measured at the HTML switch (docs/specs/typography.md, As built); Inter and
 *          JetBrains Mono, which older texts are drawn in, are left as they were
 */
export function thinningOf(face: number): number {
  if (face === MATH_FACE) {
    return 0.08;
  }

  const family = fontFamily(face);

  if (family === HAND) {
    return 0.12;
  }

  return family === SERIF && fontWeight(drawnFace(face)) < SEMIBOLD ? 0.08 : 0;
}
