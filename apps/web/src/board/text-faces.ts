// The faces a rich text's lines are drawn in (docs/specs/rich-text.md, Key functionality 1): Inter
// and JetBrains Mono, regular or bold, upright or italic, eight in all. A face is three bits, so
// the glyph atlas, the measures and the HTML texts key their work by it; a plain text is face 0,
// Inter regular, as every text was before.

/** A face's bit for bold, for italic and for mono; 0 is Inter regular. */
export const FACE_BOLD = 1;
export const FACE_ITALIC = 2;
export const FACE_MONO = 4;

/** How many faces there are: every combination of the three bits. */
export const FACE_COUNT = 8;

/** The mono family, as its CSS loads it (@fontsource/jetbrains-mono). */
export const MONO_FAMILY = 'JetBrains Mono';

/**
 * faceOf
 *
 * Args:    bold, italic, mono: a line's styles
 * Returns: its face, the three bits
 */
export function faceOf(bold: boolean, italic: boolean, mono: boolean): number {
  return (bold ? FACE_BOLD : 0) | (italic ? FACE_ITALIC : 0) | (mono ? FACE_MONO : 0);
}

/**
 * faceFont
 *
 * Args:    face: a face; px: a size in pixels
 * Returns: the CSS font of that face at that size, as a canvas or an element takes it
 */
export function faceFont(face: number, px: number): string {
  const style = (face & FACE_ITALIC) === 0 ? '' : 'italic ';
  const weight = (face & FACE_BOLD) === 0 ? 400 : 700;
  const family = (face & FACE_MONO) === 0 ? 'Inter' : `"${MONO_FAMILY}"`;

  return `${style}${String(weight)} ${String(px)}px ${family}`;
}
