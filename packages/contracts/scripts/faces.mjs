// The fixture of the texts' faces (docs/specs/typography.md): the table the front (text-faces.ts) and
// the server (lettering.rs) share, and the widths of a few texts in each face that has a font of its
// own, read here from the fonts' own tables, apart from the browser and from the server's font crate, so
// each is checked against a third reading.
import { readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { FONT_FAMILIES, FONT_WEIGHTS, fontFamily, fontWeight } from '../dist/board.brick.js';

const FONTS = new URL('../../../crates/applied-server/fonts/', import.meta.url);
const ITALIC = 16;
const FILES = ['Inter', 'SourceSerif4', 'JetBrainsMono', 'Caveat'];
const WEIGHTS = ['Regular', 'Medium', 'SemiBold', 'Bold'];
const HAND = 3;

// Texts with capitals, figures, accents, punctuation and the cut's "…"
const TEXTS = ['Order service', 'Réglé à 12:45, été 2026…', 'WAVE ijl (AV) → fin'];

// The face that draws a face: its family's nearest weight among those it has
function drawnBy(face) {
  const family = fontFamily(face);
  const italic = family === HAND ? 0 : face & ITALIC;
  const own = italic === 0 && family !== HAND ? [0, 1, 2, 3] : [0, 3];
  const asked = FONT_WEIGHTS[fontWeight(face)];
  const [nearest] = own.toSorted(
    (a, b) => Math.abs(FONT_WEIGHTS[a] - asked) - Math.abs(FONT_WEIGHTS[b] - asked),
  );

  return family | (nearest << 2) | italic;
}

// The file of a face that has one
function fileOf(face) {
  const weight = WEIGHTS[fontWeight(face)];
  const style =
    (face & ITALIC) === 0 ? weight : weight === 'Regular' ? 'Italic' : `${weight}Italic`;

  return `${FILES[fontFamily(face)]}-${style}.ttf`;
}

// What a font's tables say: its units an em, its ascent less its descent, and a character's advance
function fontAt(file) {
  const bytes = readFileSync(new URL(file, FONTS));
  const tables = new Map();

  for (let i = 0; i < bytes.readUInt16BE(4); i += 1) {
    const at = 12 + i * 16;
    tables.set(bytes.toString('latin1', at, at + 4), bytes.readUInt32BE(at + 8));
  }

  const em = bytes.readUInt16BE(tables.get('head') + 18);
  const hhea = tables.get('hhea');
  const hmtx = tables.get('hmtx');
  const long = bytes.readUInt16BE(hhea + 34);
  const cmap = tables.get('cmap');
  let map;

  // The characters of the basic plane: a subtable of format 4
  for (let i = 0; i < bytes.readUInt16BE(cmap + 2); i += 1) {
    const at = cmap + bytes.readUInt32BE(cmap + 4 + i * 8 + 4);

    if (bytes.readUInt16BE(at) === 4) {
      map = at;
    }
  }

  const glyphOf = (code) => {
    const segments = bytes.readUInt16BE(map + 6) / 2;

    for (let i = 0; i < segments; i += 1) {
      const end = bytes.readUInt16BE(map + 14 + i * 2);

      if (code > end) {
        continue;
      }

      const startAt = map + 16 + segments * 2 + i * 2;
      const start = bytes.readUInt16BE(startAt);

      if (code < start) {
        return 0;
      }

      const delta = bytes.readUInt16BE(startAt + segments * 2);
      const rangeAt = startAt + segments * 4;
      const range = bytes.readUInt16BE(rangeAt);

      if (range === 0) {
        return (code + delta) & 0xffff;
      }

      const glyph = bytes.readUInt16BE(rangeAt + range + (code - start) * 2);
      return glyph === 0 ? 0 : (glyph + delta) & 0xffff;
    }

    return 0;
  };

  return {
    centring: (bytes.readInt16BE(hhea + 4) + bytes.readInt16BE(hhea + 6)) / em,
    glyphOf,
    advance: (glyph) => bytes.readUInt16BE(hmtx + Math.min(glyph, long - 1) * 4) / em,
  };
}

// Every face with the one that draws it, its family, weight and slope as CSS names them, its file; each
// drawn face's ascent less its descent; and the widths of the texts, less the characters its font has
// not, at a font size of 1
function facesFixture() {
  const faces = Array.from({ length: 32 }, (_, face) => {
    const drawn = drawnBy(face);

    return {
      face,
      drawn,
      family: FONT_FAMILIES[fontFamily(face)],
      weight: FONT_WEIGHTS[fontWeight(drawn)],
      italic: (drawn & ITALIC) !== 0,
      file: fileOf(drawn),
    };
  });
  const own = faces.filter(({ face, drawn }) => face === drawn);

  return {
    faces,
    centrings: own.map(({ face, file }) => ({ face, centring: fontAt(file).centring })),
    widths: own.flatMap(({ face, file }) => {
      const font = fontAt(file);

      return TEXTS.map((text) =>
        Array.from(text).filter((c) => font.glyphOf(c.codePointAt(0)) !== 0),
      ).map((characters) => ({
        face,
        text: characters.join(''),
        width: characters.reduce((sum, c) => sum + font.advance(font.glyphOf(c.codePointAt(0))), 0),
      }));
    }),
  };
}

/** The fixture, as write-fixtures.mjs writes it. */
export const FACES = facesFixture();
