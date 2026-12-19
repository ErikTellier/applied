// A formula set as on paper, read as the server wrote it (docs/specs/formulas-for-people.md, item 30):
// the twenty formulas of fixtures/set-formulas.json, which crates/applied-server/tests/set_formulas.rs
// writes and checks on its side.
import { readFileSync } from 'node:fs';
import { fitSet, readSet, SET_LEAST, type SetFormula } from '../src/board.set-formula.js';

interface Case {
  text: string;
  set: string;
  width: number;
  ascent: number;
  descent: number;
  letters: [string, number, number, number][];
  rules: [number, number, number, number][];
  half: { scale: number; width: number; letters: number; rules: number };
}

const cases = JSON.parse(
  readFileSync(new URL('../fixtures/set-formulas.json', import.meta.url), 'utf8'),
) as Case[];

describe('readSet', () => {
  it.each(cases.map((one) => [one.text, one] as const))('reads %s', (_, one) => {
    const set = readSet(one.set);
    expect([set.width, set.ascent, set.descent]).toEqual([one.width, one.ascent, one.descent]);
    expect(set.letters.map(({ code, x, y, size }) => [code, x, y, size])).toEqual(one.letters);
    expect(set.rules.map(({ x, y, width, height }) => [x, y, width, height])).toEqual(one.rules);

    const half = fitSet(set, set.width * 0.5);
    expect(half.scale).toBeCloseTo(one.half.scale, 9);
    expect(half.set.width).toBeCloseTo(one.half.width, 9);
    expect(half.set.letters).toHaveLength(one.half.letters);
    expect(half.set.rules).toHaveLength(one.half.rules);
  });

  it('reads anything', () => {
    expect(readSet('')).toEqual({ width: 0, ascent: 0, descent: 0, letters: [], rules: [] });
    expect(() => readSet('\u{E021}\u{E022}abc\u{E020}')).not.toThrow();
  });
});

describe('fitSet', () => {
  const set: SetFormula = {
    width: 10,
    ascent: 1,
    descent: 0.2,
    letters: [0, 2, 4, 6, 8].map((x) => ({ code: 'x', x, y: 0, size: 1 })),
    rules: [{ x: 0, y: 0, width: 10, height: 0.1 }],
  };

  it('leaves a formula that has its room', () => {
    expect(fitSet(set, 10)).toEqual({ scale: 1, set });
  });

  it('makes one smaller, then cuts it', () => {
    expect(fitSet(set, 8).scale).toBeCloseTo(0.8);
    const cut = fitSet(set, 3);
    expect(cut.scale).toBe(SET_LEAST);
    expect(cut.set.letters.at(-1)?.code).toBe('…');
    expect(cut.set.rules[0]?.width).toBeLessThan(5);
  });
});
