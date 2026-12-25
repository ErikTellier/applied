// A brick's text as glyph instances (docs/specs/brick.md, Front): its laid-out lines
// (text-layout.ts), each centred on the brick or against its room's left or right edge
// (docs/specs/free-text.md), the capitals centred in each line's height, each
// glyph a quad of the font's atlas. Written once, when the text's cell is built; drawn
// instanced, one draw a cell and a size (board-glyphs.ts). A turned brick's text
// (docs/specs/rotation.md) is laid out unturned; each glyph carries the brick's centre and angle,
// and the vertex shader turns it about that centre. A rich text's rows (docs/specs/rich-text.md)
// are written each in its face and size, a bullet's mark before its text, a divider as the font's
// solid patch stretched across the room, as an underline and the rule through a line are. The space a
// look adds between its letters (docs/specs/inspector-looks.md, item 13) moves the pen. A checkbox and the ground of
// a link (docs/specs/one-simple-app.md, items 23 and 24) are one quad each, whose shape the shader draws.
import { toneOf } from '@applied/contracts/rich-text';
import type { SetFormula } from '@applied/contracts/set-formula';
import {
  BULLET,
  CHECK_SIDE,
  DIVIDER_THICKNESS,
  LINK_PAD,
  LINK_TALL,
  lineStart,
  rowStart,
  ruleThickness,
  STRIKE_RISE,
  type TextLayout,
  type TextRow,
  UNDERLINE_DROP,
} from './text-layout.js';
import { MATH_FACE } from './text-faces.js';
import {
  MARK_BLUE,
  MARK_EMPTY,
  MARK_GREY,
  MARK_GROUND,
  MARK_STEP,
  MARK_TICKED,
} from './text-marks.js';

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
  glyphOf(character: string, face?: number): Glyph | undefined;
  capHeight: number;
  /** How far below a line's middle a face's baseline lies, twice, at a font size of 1: its capitals'
   * height when they are centred, as every face's are when left out (docs/specs/typography.md). */
  centringOf?: ((face: number) => number) | undefined;
  /** A patch of the atlas that reads as inside everywhere: a divider's rule (rich-text.md). */
  solid?: { u0: number; v0: number; u1: number; v1: number } | undefined;
}

/**
 * The floats of a glyph instance: x, y, width, height, u0, v0, u1, v1, the brick's rank, then the
 * brick's centre (x, y) and angle in turns, the glyph turned about that centre
 * (docs/specs/rotation.md). The u0 holds the text's colour too (docs/specs/diamond-and-colours.md):
 * COLOR_STEP times its index above the atlas's coordinate, which lies from 0 to 1. Last, the slot of
 * the frame the brick is drawn within (clips.ts).
 */
export const GLYPH_FLOATS = 13;

/** Where a glyph's rank lies in its instance; its brick's centre and angle follow it. */
export const GLYPH_RANK = 8;

/** Where the slot of its brick's frame lies in a glyph's instance. */
export const GLYPH_CLIP = 12;

/** The step of the colour in a glyph's u0. */
export const COLOR_STEP = 2;

/** What is added to a glyph's colour for a fill's paint, and for a line's drawn lighter, in place of a
 * text's shade: a small table's (docs/specs/one-simple-app.md, item 21). */
export const FILLS_INK = 1024;
export const LINES_INK = 1280;

/** How much of its colour a small table's line between its cells keeps. */
export const LINES_FADE = 0.4;

/** The step of the atlas's page in a glyph's v0 (docs/specs/typography.md): PAGE_STEP times its page
 * above its coordinate on it, which lies from 0 to 1. */
export const PAGE_STEP = 2;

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
 *          size code and its frame's width packed, -(1 + code + 256 × width) (board-glyphs.ts,
 *          docs/specs/free-values.md): exact in a float32, a frame being 32 000 wide at most
 */
export function titleTurn(title: TitleAnchor): number {
  return -(1 + title.textSize + 256 * Math.round(Math.max(title.width, 0)));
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
 *   - clip:     the slot of the frame the brick is drawn within (clips.ts), 0 for none
 *   - lines:    the colour of a small table's lines, its text's when left out
 *   - border:   the width of its border, in board units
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
  clip = 0,
  lines = color,
  border = 0,
): number {
  if (layout.rows) {
    return writeRows(
      out,
      layout,
      layout.rows,
      centreX,
      centreY,
      rank,
      font,
      color,
      angle,
      title,
      clip,
      lines,
      border,
    );
  }

  const { fontSize, lineHeight } = layout;
  // A plain text's lines are in one face, its brick's font (docs/specs/typography.md)
  const face = layout.face ?? 0;
  const spacing = layout.spacing ?? 0;
  // The baseline of the first line: its capitals centred in its height (a frame's title moved
  // above its frame)
  let baseline =
    centreY +
    layout.offsetY -
    (layout.lines.length * lineHeight) / 2 +
    (lineHeight + centring(font, face) * fontSize) / 2;
  let written = 0;

  for (const line of layout.lines) {
    const characters = Array.from(line);
    const width =
      (characters.reduce((sum, c) => sum + (font.glyphOf(c, face)?.advance ?? 0), 0) +
        Math.max(characters.length - 1, 0) * spacing) *
      fontSize;
    let pen = lineStart(width, centreX, layout);

    for (const character of characters) {
      const glyph = font.glyphOf(character, face);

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
          clip,
        );
        written += 1;
      }

      pen += (glyph.advance + spacing) * fontSize;
    }

    baseline += lineHeight;
  }

  return written;
}

// No patch to draw a rule with
const NONE = { u0: 0, v0: 0, u1: 0, v1: 0 };

// How far below a line's middle a face's baseline lies, twice, at a font size of 1
function centring(font: GlyphFont, face: number): number {
  return font.centringOf ? font.centringOf(face) : font.capHeight;
}

// A rich text's rows written: the block's middle on the brick's centre, each row's capitals
// centred in its height, its characters in its face from its start (a bullet's mark first), a
// divider a rule across the room in the text's colour
function writeRows(
  out: number[],
  layout: TextLayout,
  rows: readonly TextRow[],
  centreX: number,
  centreY: number,
  rank: number,
  font: GlyphFont,
  color: number,
  angle: number,
  title: TitleAnchor | undefined,
  clip: number,
  lines: number,
  border: number,
): number {
  const last = rows[rows.length - 1];
  // The block's height: the layout's, or its last row's bottom
  const block = layout.blockHeight ?? (last ? last.top + last.height : 0);
  const top = centreY + layout.offsetY - block / 2;
  const anchorX = title ? title.x : centreX;
  const anchorY = title ? title.y : centreY;
  const turn = title ? titleTurn(title) : angle;
  const spacing = layout.spacing ?? 0;
  let written = 0;
  // The colour being written: the text's, a row's own, or a tone's (docs/specs/formulas.md)
  let ink = color;

  const quad = (
    x: number,
    y: number,
    width: number,
    height: number,
    u: { u0: number; v0: number; u1: number; v1: number },
  ): void => {
    out.push(x, y, width, height, u.u0 + ink * COLOR_STEP, u.v0, u.u1, u.v1, rank);
    out.push(anchorX, anchorY, turn, clip);
    written += 1;
  };

  // A small table's fills and lines, under its words (grid-layout.ts)
  for (const rect of font.solid ? (layout.rects?.(border) ?? []) : []) {
    ink = rect.line ? LINES_INK + lines : FILLS_INK + rect.paint;
    /* v8 ignore next */
    quad(centreX + rect.x, centreY + rect.y, rect.width, rect.height, font.solid ?? NONE);
  }

  // A formula set as on paper: each letter at its place, its rules of the solid patch
  const writeSet = (set: SetFormula, size: number, start: number, baseline: number): void => {
    for (const letter of set.letters) {
      const glyph = font.glyphOf(letter.code, MATH_FACE);

      if (glyph && glyph.width > 0 && glyph.height > 0) {
        const at = size * letter.size;
        quad(
          start + letter.x * size + glyph.x * at,
          baseline + letter.y * size + glyph.y * at,
          glyph.width * at,
          glyph.height * at,
          glyph,
        );
      }
    }

    for (const rule of font.solid ? set.rules : []) {
      const { x, y, width, height } = rule;
      /* v8 ignore next */
      quad(start + x * size, baseline + y * size, width * size, height * size, font.solid ?? NONE);
    }
  };

  for (const row of rows) {
    ink = row.color ?? color;

    if (row.divider) {
      // The room's width, or the row's when the text is not in a room (a label)
      const width = layout.room > 0 ? layout.room : row.width;
      const start = layout.room > 0 ? centreX - layout.room / 2 : centreX - width / 2;

      if (font.solid) {
        quad(
          start,
          top + row.top + (row.height - DIVIDER_THICKNESS) / 2,
          width,
          DIVIDER_THICKNESS,
          font.solid,
        );
      }

      continue;
    }

    // A plot's numbers, each at its place (plots.ts)
    for (const mark of row.marks ?? []) {
      const base = top + row.top + mark.y + (centring(font, row.face) * row.fontSize) / 2;
      let pen = centreX - row.width / 2 + mark.x;

      for (const character of mark.text) {
        const glyph = font.glyphOf(character, row.face);

        if (glyph && glyph.width > 0 && glyph.height > 0) {
          const { x, y, width, height } = glyph;
          const size = row.fontSize;
          quad(pen + x * size, base + y * size, width * size, height * size, glyph);
        }

        pen += (glyph?.advance ?? 0) * row.fontSize;
      }
    }

    if (row.set) {
      const { set, fontSize } = row;
      const middle = top + row.top + (row.height + (set.ascent - set.descent) * fontSize) / 2;
      writeSet(set, fontSize, rowStart(row, centreX, layout), middle);
      continue;
    }

    const size = row.fontSize;
    const baseline =
      top +
      row.top +
      (row.lead ?? 0) +
      ((row.band ?? row.height) + centring(font, row.face) * size) / 2;
    const start = rowStart(row, centreX, layout);
    // The middle of the words' line, which a square and a link's ground are centred on
    const middle = top + row.top + (row.lead ?? 0) + (row.band ?? row.height) / 2;

    const mark = (kind: number, tint: number, x: number, width: number, height: number): void => {
      if (font.solid) {
        const was = ink;
        ink = tint + kind * MARK_STEP;
        quad(x, middle - height / 2, width, height, font.solid);
        ink = was;
      }
    };

    const writeText = (text: string, from: number): void => {
      let pen = from;

      for (const character of text) {
        const tone = toneOf(character);

        if (tone !== undefined) {
          ink = tone === 0 ? (row.color ?? color) : tone;
          continue;
        }

        const glyph = font.glyphOf(character, row.face);

        if (!glyph) {
          continue;
        }

        if (glyph.width > 0 && glyph.height > 0) {
          quad(
            pen + glyph.x * size,
            baseline + glyph.y * size,
            glyph.width * size,
            glyph.height * size,
            glyph,
          );
        }

        pen += (glyph.advance + spacing) * size;
      }
    };

    if (row.bullet) {
      writeText(BULLET, start);
    }

    if (row.check !== undefined) {
      const [kind, tint] = row.check ? [MARK_TICKED, MARK_BLUE] : [MARK_EMPTY, MARK_GREY];
      mark(kind, tint, start, CHECK_SIDE * size, CHECK_SIDE * size);
    }

    if (row.parts) {
      for (const { text, x, width, set, size: own, link } of row.parts) {
        if (link) {
          const from = start + row.indent + x;
          const pad = link.web ? 0 : LINK_PAD * size;
          const was = ink;
          ink = link.gone ? MARK_GREY : MARK_BLUE;

          if (!link.web) {
            mark(MARK_GROUND, ink, from, width, LINK_TALL * size);
          }

          writeText(text, from + pad);

          if (font.solid && (link.web || link.gone)) {
            const rule = ruleThickness(size);
            const under = link.gone ? -STRIKE_RISE * size - rule / 2 : UNDERLINE_DROP * size;
            quad(from + pad, baseline + under, width - 2 * pad, rule, font.solid);
          }

          ink = was;
        } else if (set) {
          writeSet(set, own, start + row.indent + x, baseline);
        } else {
          writeText(text, start + row.indent + x);
        }
      }
    } else {
      writeText(row.text, start + row.indent);
    }

    if ((row.underline || row.strike) && font.solid && row.text !== '') {
      const rule = ruleThickness(size);
      // As long as the browser's: the space after the last letter with it
      const width = row.width - row.indent + spacing * size;

      if (row.underline) {
        quad(start + row.indent, baseline + UNDERLINE_DROP * size, width, rule, font.solid);
      }

      if (row.strike) {
        quad(start + row.indent, baseline - STRIKE_RISE * size - rule / 2, width, rule, font.solid);
      }
    }
  }

  return written;
}
