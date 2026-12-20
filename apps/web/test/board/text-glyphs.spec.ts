// A text as glyph instances: each line centred on the brick, its capitals centred in the line's
// height, each glyph at the pen plus its offset, scaled by the font size, with the brick's rank.
import { GLYPH_FLOATS, writeGlyphs, type GlyphFont } from '../../src/board/text-glyphs.js';

// A font whose capitals are 0.6 high: "a" half the size wide, its quad 0.1 right of the pen and
// 0.8 above the baseline; a space draws nothing; "?" the font lacks
const font: GlyphFont = {
  capHeight: 0.6,
  glyphOf: (character) => {
    const a = {
      advance: 0.5,
      x: 0.1,
      y: -0.8,
      width: 0.4,
      height: 1,
      u0: 0,
      v0: 0.5,
      u1: 0.25,
      v1: 1,
    };

    switch (character) {
      case 'a':
        return a;
      case ' ':
        return { ...a, width: 0, height: 0 };
      default:
        return undefined;
    }
  },
};

// The instances of a list of floats, GLYPH_FLOATS each
const instances = (floats: number[]): number[][] =>
  Array.from({ length: floats.length / GLYPH_FLOATS }, (_, i) =>
    floats.slice(i * GLYPH_FLOATS, (i + 1) * GLYPH_FLOATS),
  );

describe('writeGlyphs', () => {
  it('centres each line on the brick, its capitals in its height, each glyph at the pen, turned with it', () => {
    const out: number[] = [];

    // Size 10, lines 20 high: "aa" 10 wide, "a" 5 wide; the block 40 high centred on (100, 50)
    const written = writeGlyphs(
      out,
      { lines: ['aa', 'a'], fontSize: 10, lineHeight: 20, align: 0, room: 0, offsetY: 0 },
      100,
      50,
      7,
      font,
      0,
      0.25,
    );

    expect(written).toBe(3);
    // First baseline: 30 + (20 + 6) / 2 = 43; the quads 8 above it; each glyph carries the
    // brick's centre and angle, turned about it by the shader (docs/specs/rotation.md)
    expect(instances(out)).toEqual([
      [96, 35, 4, 10, 0, 0.5, 0.25, 1, 7, 100, 50, 0.25, 0],
      [101, 35, 4, 10, 0, 0.5, 0.25, 1, 7, 100, 50, 0.25, 0],
      [98.5, 55, 4, 10, 0, 0.5, 0.25, 1, 7, 100, 50, 0.25, 0],
    ]);
  });

  it('advances over spaces and skips what the font lacks', () => {
    const out: number[] = [];

    const written = writeGlyphs(
      out,
      { lines: ['a a?'], fontSize: 10, lineHeight: 10, align: 0, room: 0, offsetY: 0 },
      0,
      0,
      1,
      font,
    );

    expect(written).toBe(2);
    // "a a" is 15 wide ("?" has no glyph): the first at -7.5, the second two advances on
    expect(instances(out).map(([x]) => x)).toEqual([-6.5, 3.5]);
  });
});

// docs/specs/typography.md: a text's glyphs in its face, its lines about the face's own centring
describe('a face', () => {
  it('asks for its glyphs and centres its lines on its own measure', () => {
    const asked = new Set<number | undefined>();
    const out: number[] = [];
    const faced: GlyphFont = {
      ...font,
      centringOf: (face) => (face === 1 ? 0.8 : 0.6),
      glyphOf: (character, face) => {
        asked.add(face);
        return font.glyphOf(character);
      },
    };

    writeGlyphs(
      out,
      { lines: ['a'], fontSize: 10, lineHeight: 20, align: 0, room: 0, offsetY: 0, face: 1 },
      0,
      0,
      1,
      faced,
    );

    expect([...asked]).toEqual([1]);
    // The baseline: -10 + (20 + 8) / 2 = 4; the quad 8 above it
    expect(out[1]).toBe(-4);
  });
});
