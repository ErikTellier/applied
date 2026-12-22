// Typing inside a formula set as on paper (docs/specs/plots-and-algebra.md, item 34): where the caret stands in the
// drawing, where the arrows and Tab take it, and what the keys of the shapes write. The parts of the drawings are the
// server's own answers to these formulas.
import type { Spot } from '../../src/api/lines.js';
import {
  besideHole,
  boxWords,
  caretPlace,
  holesOf,
  leaves,
  outOf,
  overOrUnder,
  shapeKey,
  stepIn,
} from '../../src/ui/variables-page/drawn-caret.js';

const HALF: Spot[] = [
  [0.12, -1.07, 0.5, 0.64, 2, 3],
  [0.12, -0.08, 0.5, 0.64, 4, 5],
];
const OVER_NOTHING: Spot[] = [
  [0.16, -1.07, 0.5, 0.64, 2, 3],
  [0.12, -0.08, 0.58, 0.5, 4, 4],
];
const OVER_SUM: Spot[] = [
  [0.95, -1.07, 0.5, 0.64, 2, 3],
  [0.12, -0.08, 0.5, 0.64, 5, 6],
  [0.84, 0.01, 0.72, 0.6, 6, 7],
  [1.78, -0.08, 0.5, 0.66, 7, 8],
];
const ROOT: Spot[] = [[0.85, -0.5, 0.58, 0.5, 7, 7]];
const SQUARE: Spot[] = [
  [0, -0.48, 0.56, 0.49, 2, 3],
  [0.62, -0.85, 0.35, 0.45, 4, 5],
];
const EMPTY_POWER: Spot[] = [
  [0, -0.48, 0.56, 0.49, 2, 3],
  [0.62, -0.75, 0.41, 0.35, 4, 6],
];
const HALF_AND_THREE: Spot[] = [
  ...HALF,
  [0.96, -0.56, 0.72, 0.6, 6, 7],
  [1.89, -0.64, 0.5, 0.66, 8, 9],
];

describe('caretPlace', () => {
  it('stands beside the part it touches', () => {
    expect(caretPlace('= 1/2', HALF, 5)).toEqual({ x: 0.62, top: -0.08, height: 0.64 });
    expect(caretPlace('= 1/2', HALF, 4)).toEqual({ x: 0.12, top: -0.08, height: 0.64 });
    expect(caretPlace('= 1/2', HALF, 3)).toMatchObject({ x: 0.62, top: -1.07 });
  });

  it('is in the empty box, with or without brackets the drawing does not show', () => {
    expect(caretPlace('= 1/', OVER_NOTHING, 4)?.hole).toBe(OVER_NOTHING[1]);
    expect(caretPlace('= sqrt()', ROOT, 7)?.hole).toBe(ROOT[0]);
    expect(caretPlace('= a^()', EMPTY_POWER, 5)?.hole).toBe(EMPTY_POWER[1]);
    expect(caretPlace('= a^()', EMPTY_POWER, 3)?.hole).toBeUndefined();
  });

  it('is after the whole fraction past a space or its bracket, as tall as it is', () => {
    for (const [text, spots] of [
      ['= 1/2 ', HALF],
      ['= 1/(2+3)', OVER_SUM],
    ] as const) {
      const place = caretPlace(text, spots, text.length);
      expect(place?.top).toBe(-1.07);
      expect(place?.height).toBeGreaterThan(1.6);
    }
  });

  it('tells the place after a root or a bracket from the one inside it', () => {
    const root: Spot[] = [[0.85, -0.64, 0.5, 0.66, 7, 8]];
    expect(caretPlace('= sqrt(9)', root, 9)?.x).toBeGreaterThan(
      caretPlace('= sqrt(9)', root, 8)?.x ?? 0,
    );
    expect(stepIn('= sqrt(9)', root, 8, 'right')).toBe(9);
  });

  it('has none in a drawing without parts', () => {
    expect(caretPlace('=', [], 1)).toBeUndefined();
  });
});

describe('the arrows', () => {
  it('go over the brackets a fraction does not show', () => {
    // "/(" and "(2" are one place to the eye
    expect(stepIn('= 1/(2+3)', OVER_SUM, 3, 'right')).toBe(4);
    expect(stepIn('= 1/(2+3)', OVER_SUM, 4, 'right')).toBe(6);
    expect(stepIn('= 1/(2+3)', OVER_SUM, 8, 'right')).toBe(9);
    expect(stepIn('= 1/(2+3)', OVER_SUM, 9, 'right')).toBeUndefined();
  });

  it('go from a denominator to its numerator and back', () => {
    expect(overOrUnder('= 1/2', HALF, 5, 'up')).toBe(3);
    expect(overOrUnder('= 1/2', HALF, 3, 'down')).toBe(5);
    expect(overOrUnder('= 1/2', HALF, 3, 'up')).toBeUndefined();
  });

  it('go out of a denominator or a power at the end, not of a plain number', () => {
    expect(leaves('= 1/2', HALF, 5)).toBe(true);
    expect(leaves('= x^2', SQUARE, 5)).toBe(true);
    expect(leaves('= 1/2 + 3', HALF_AND_THREE, 9)).toBe(false);
    expect(leaves('= 1/', OVER_NOTHING, 4)).toBe(false);
  });
});

describe('Tab', () => {
  it('goes from one empty box to the next, and back', () => {
    const both: Spot[] = [...OVER_NOTHING, [1.5, -0.5, 0.58, 0.5, 12, 12]];
    const text = '= 1/ + sqrt()';
    expect(holesOf(text, both)).toEqual([4, 12]);
    expect(besideHole('= 1/() + sqrt()', 5, false)).toBe(14);
    expect(besideHole('= 1/() + sqrt()', 14, true)).toBe(5);
    expect(besideHole('= 1/() + sqrt()', 14, false)).toBeUndefined();
  });

  it('finds the boxes of the bounds and of the values, in the text as it is now', () => {
    expect(besideHole('= sum(k; k = ..)', 7, false)).toBe(13);
    expect(besideHole('= sum(k; k = 1..)', 14, false)).toBe(16);
    expect(besideHole('= if(; ; )', 5, false)).toBe(7);
    expect(besideHole('= (1)/()', 4, false)).toBe(7);
    // Nothing is missing in these
    expect(besideHole('= (-2)*3 + n!', 0, false)).toBeUndefined();
    expect(besideHole('= [1..10]', 0, false)).toBeUndefined();
  });

  it('goes out of brackets that hold something', () => {
    expect(outOf('= sqrt(2 + (3))', 8)).toBe(15);
    expect(outOf('= sqrt()', 7)).toBeUndefined();
    expect(outOf('= 1 + 2', 5)).toBeUndefined();
  });
});

describe('shapeKey', () => {
  it('closes the brackets it opens, but not before a name', () => {
    expect(shapeKey('= sqrt', 6, 6, '(')).toEqual({ start: 6, end: 6, text: '()', caret: 7 });
    expect(shapeKey('= 2 * a', 6, 6, '(')).toBeUndefined();
    expect(shapeKey('= [', 3, 3, 'x')).toBeUndefined();
  });

  it('goes over the bracket already there', () => {
    expect(shapeKey('= sqrt(2)', 8, 8, ')')).toMatchObject({ text: ')', caret: 9 });
    // One is missing: it is typed
    expect(shapeKey('= ((2)', 5, 5, ')')).toBeUndefined();
  });

  it('takes what is selected in a fraction, a power or brackets', () => {
    expect(shapeKey('= x + 1', 2, 7, '/')).toMatchObject({ text: '(x + 1)/', caret: 10 });
    expect(shapeKey('= x', 2, 3, '^')).toMatchObject({ text: 'x^' });
    expect(shapeKey('= x + 1', 2, 7, '(')).toMatchObject({ text: '(x + 1)' });
    // Without a selection, they are typed as they are
    expect(shapeKey('= x', 3, 3, '/')).toBeUndefined();
  });

  it('takes an empty pair away whole, and leaves the name before "=" alone', () => {
    expect(shapeKey('= sqrt()', 7, 7, 'Backspace')).toEqual({
      start: 6,
      end: 8,
      text: '',
      caret: 6,
    });
    expect(shapeKey('= sqrt(2)', 8, 8, 'Backspace')).toBeUndefined();
    expect(shapeKey('f = 2', 1, 1, '(')).toBeUndefined();
  });
});

it('says which box is empty', () => {
  const said = (text: string, spots: Spot[], at: number): string | undefined =>
    boxWords(text, caretPlace(text, spots, at));
  expect(said('= 1/', OVER_NOTHING, 4)).toBe('Denominator, empty');
  expect(said('= a^()', EMPTY_POWER, 5)).toBe('Power, empty');
  expect(said('= sqrt()', ROOT, 7)).toBe('Under the root, empty');
  expect(said('= 1/2', HALF, 5)).toBeUndefined();
});
