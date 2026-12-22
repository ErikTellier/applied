// @vitest-environment jsdom
// A formula set as on paper on the board and in the fields (docs/specs/formulas-for-people.md, items 30 to
// 40): the browser's drawing and what a reader is told, its row in a text, its quads on the GPU, the caret a press puts,
// and where the boxes of its letters go.
import { readFileSync } from 'node:fs';
import { withoutRuns, writeRun } from '@applied/contracts/rich-text';
import { readSet } from '@applied/contracts/set-formula';
import { letterPlaces } from '../../src/board/block-boxes.js';
import { firstLine } from '../../src/board/first-line.js';
import { FaceLoads } from '../../src/board/face-loads.js';
import { setSvg, spoken } from '../../src/board/set-svg.js';
import { MATH_FACE, MATH_FAMILY } from '../../src/board/text-faces.js';
import { GLYPH_FLOATS, writeGlyphs, type GlyphFont } from '../../src/board/text-glyphs.js';
import { layoutText } from '../../src/board/text-layout.js';
import type { Spot } from '../../src/api/lines.js';
import { spotAt } from '../../src/ui/variables-page/set-formula.js';

const [manning] = JSON.parse(
  readFileSync('../../packages/contracts/fixtures/set-formulas.json', 'utf8'),
) as { text: string; set: string }[];
const text = manning?.text ?? '';
const set = readSet(manning?.set ?? '');
// A set line of a rich text: its mark, its places, then what was typed
const line = `\u{E004}${manning?.set ?? ''}\u{E005}${text}`;
const measure = (words: string): number => Array.from(words).length * 0.5;

describe('setSvg', () => {
  it('draws each letter and rule at its place, at the size asked', () => {
    const svg = setSvg(set, 20, text);
    expect(svg.querySelectorAll('text')).toHaveLength(set.letters.length);
    expect(svg.querySelectorAll('rect')).toHaveLength(1);
    expect(Number(svg.getAttribute('width'))).toBeCloseTo(set.width * 20);
    expect(svg.getAttribute('font-family')).toContain(MATH_FAMILY);
    expect(svg.getAttribute('aria-label')).toMatch(/^Q equals 1 over n A R h to the power/);
  });

  it('says the signs in words', () => {
    expect(spoken('= a^2 + b^2 <= vec(c)')).toBe(
      'a squared + b squared at most vector (c)'.replace('+', 'plus'),
    );
    expect(spoken('x -> infinity')).toBe('x to infinity');
  });
});

describe('a set line in a text', () => {
  const laid = (width: number) => layoutText(line, 1, width, 200, measure, 0, 0, true).rows?.[0];

  it('is one row as large as its room lets it be, and never wrapped', () => {
    const wide = laid(400);
    const narrow = laid(100);
    expect(wide?.face).toBe(MATH_FACE);
    expect(wide?.set?.letters).toHaveLength(set.letters.length);
    expect(narrow?.fontSize).toBeLessThan(wide?.fontSize ?? 0);
    expect(narrow?.width).toBeLessThanOrEqual(100);
  });

  it('is written as a quad a letter, and one for the bar', () => {
    const glyph = {
      advance: 0.5,
      x: 0,
      y: -0.7,
      width: 0.5,
      height: 0.7,
      u0: 0,
      v0: 0,
      u1: 1,
      v1: 1,
    };
    const faces = new Set<number | undefined>();
    const font: GlyphFont = {
      capHeight: 0.7,
      solid: glyph,
      glyphOf: (_, face) => {
        faces.add(face);
        return glyph;
      },
    };
    const out: number[] = [];
    const written = writeGlyphs(
      out,
      layoutText(line, 1, 400, 200, measure, 0, 0, true),
      0,
      0,
      1,
      font,
    );
    expect(written).toBe(set.letters.length + 1);
    expect(out).toHaveLength(written * GLYPH_FLOATS);
    expect([...faces]).toEqual([MATH_FACE]);
  });
});

describe('a formula among the words', () => {
  const run = writeRun({ id: 5, set: manning?.set ?? '', text });
  const laid = (words: string, width: number, height = 300) =>
    layoutText(words, 1, width, height, measure, 0, 0, true).rows ?? [];

  it('sits on the line of its words, which grows for it', () => {
    const [row] = laid(`so ${run}, then`, 900);
    const [plain] = laid('so, then', 900);
    const [before, formula, after] = row?.parts ?? [];
    expect(before?.text).toBe('so ');
    expect(formula?.set?.letters).toHaveLength(set.letters.length);
    expect(formula?.x).toBeCloseTo(before?.width ?? 0);
    expect(after?.x).toBeCloseTo((formula?.x ?? 0) + (formula?.width ?? 0));
    expect(row?.band).toBe(plain?.height);
    expect(row?.height).toBeGreaterThan(plain?.height ?? Infinity);
    expect(row?.lead).toBeGreaterThan(0);
  });

  it('wraps whole, shrinks in a narrow box, and is cut whole', () => {
    const wrapped = laid(`some words before it ${run}`, 260);
    expect(wrapped.length).toBeGreaterThan(1);
    expect(wrapped.filter((row) => row.parts)).toHaveLength(1);

    const [narrow] = laid(run, 120);
    const [wide] = laid(run, 900);
    expect(narrow?.parts?.[0]?.size).toBeLessThan(wide?.parts?.[0]?.size ?? 0);

    for (const row of laid(`${run} ${run} ${run} ${run} ${run}`, 200, 60)) {
      expect(withoutRuns(row.text)).not.toContain('\u{E006}');
    }
  });

  it('is drawn letter for letter on the GPU, its words beside it', () => {
    const glyph = {
      advance: 0.5,
      x: 0,
      y: -0.7,
      width: 0.5,
      height: 0.7,
      u0: 0,
      v0: 0,
      u1: 1,
      v1: 1,
    };
    const font: GlyphFont = { capHeight: 0.7, solid: glyph, glyphOf: () => glyph };
    const out: number[] = [];
    const layout = layoutText(`so ${run}`, 1, 900, 200, measure, 0, 0, true);
    expect(writeGlyphs(out, layout, 0, 0, 1, font)).toBe(set.letters.length + 1 + 3);
  });

  it('names its object as it is typed', () => {
    expect(firstLine(`Flow ${run}`)).toBe(`Flow ${text}`);
    // Alone on its line, without the places of its signs
    expect(firstLine(`${line}\n\u{E003}22.4`)).toBe(text);
  });
});

describe('the maths font', () => {
  it('is asked for by the first formula, and no width waits for it', async () => {
    const asked: number[] = [];
    const loads = new FaceLoads((face) => {
      asked.push(face);
      return Promise.resolve();
    });
    await loads.askAll();
    expect(asked).not.toContain(MATH_FACE);
    expect(loads.complete).toBe(true);
    expect(loads.has(MATH_FACE)).toBe(false);
    await loads.ask(MATH_FACE);
    expect(loads.has(MATH_FACE)).toBe(true);
  });
});

describe('spotAt', () => {
  // "12/3": the fraction, its top, its bottom
  const spots: Spot[] = [
    [0, -1, 2, 2, 0, 4],
    [0, -1, 2, 0.8, 0, 2],
    [0.5, 0.2, 1, 0.8, 3, 4],
  ];

  it('gives the near side of the smallest part pressed, or of the nearest one', () => {
    expect(spotAt(spots, 0.2, -0.5)).toBe(0);
    expect(spotAt(spots, 1.8, -0.5)).toBe(2);
    expect(spotAt(spots, 0.6, 0.5)).toBe(3);
    expect(spotAt(spots, 9, 0)).toBe(4);
    expect(spotAt([], 0, 0)).toBeUndefined();
  });
});

describe('letterPlaces', () => {
  const formula = { x: 1000, y: 500, width: 200, height: 80 };

  it('puts the letters in a column on the left, centred on the formula', () => {
    const places = letterPlaces(formula, 3, []);
    expect(places.map(({ x }) => x)).toEqual([760, 760, 760]);
    expect(places.map(({ y }) => y)).toEqual([416, 504, 592]);
  });

  it('goes further left when something stands there', () => {
    const [place] = letterPlaces(formula, 1, [{ x: 800, y: 500, width: 100, height: 80 }]);
    expect(place?.x).toBe(520);
  });
});
