// The palette's shapes (docs/specs/plots-and-algebra.md, item 35): what a press on one writes, with and without something
// selected, and that none is offered that the engine does not know.
import { readFileSync } from 'node:fs';
import { placeShape, shapeFor, TABS, type Shape } from '../../src/ui/variables-page/shapes.js';

const all = TABS.flatMap(({ shapes }) => shapes);
const named = (note: string): Shape => {
  const shape = all.find((one) => one.note === note);

  if (!shape) {
    throw new Error(`No shape is "${note}"`);
  }

  return shape;
};

// The text after a press, the caret shown by "|"
const pressed = (typed: string, start: number, end: number, note: string): string => {
  const next = placeShape(typed, start, end, named(note));
  const text = typed.slice(0, next.start) + next.text + typed.slice(next.end);
  return `${text.slice(0, next.caret)}|${text.slice(next.caret)}`;
};

describe('placeShape', () => {
  it('puts a shape at the caret, its first box ready', () => {
    expect(pressed('= ', 2, 2, 'Fraction')).toBe('= (|)/()');
    expect(pressed('= 2 + ', 6, 6, 'Integral, with its bounds')).toBe('= 2 + int(|; x = ..)');
    expect(pressed('= ', 2, 2, 'Pi')).toBe('= π|');
  });

  it('puts a power on the value before it, and makes a box for it when there is none', () => {
    expect(pressed('= x', 3, 3, 'Squared')).toBe('= x^2|');
    expect(pressed('= x', 3, 3, 'Power')).toBe('= x^(|)');
    expect(pressed('= ', 2, 2, 'Power')).toBe('= (|)^()');
  });

  it('takes what is selected in its first box, and goes to the next', () => {
    expect(pressed('= a + b', 2, 7, 'Fraction')).toBe('= (a + b)/(|)');
    expect(pressed('= a', 2, 3, 'Fraction')).toBe('= a/(|)');
    expect(pressed('= a + b', 2, 7, 'Square root')).toBe('= sqrt(a + b)|');
    expect(pressed('= a', 2, 3, 'Brackets')).toBe('= (a)|');
    expect(pressed('= x', 2, 3, 'Squared')).toBe('= x^2|');
  });

  it('keeps two names apart, and leaves the name before "=" alone', () => {
    expect(pressed('= a', 3, 3, 'Square root')).toBe('= a sqrt(|)');
    expect(pressed('= 2', 3, 3, 'Fraction')).toBe('= 2(|)/()');
    expect(pressed('Q = ', 1, 1, 'Mean')).toBe('Q = mean(|)');
  });
});

it('takes the place of the word it was found by', () => {
  const taken = (typed: string, from: number, note: string): string => {
    const next = shapeFor(typed, from, typed.length, named(note));
    return typed.slice(0, next.start) + next.text;
  };
  expect(taken('= 2 + area', 6, 'Integral, with its bounds')).toBe('= 2 + int(; x = ..)');
  expect(taken('= x squared', 4, 'Squared')).toBe('= x^2');
  expect(taken('= squared', 2, 'Squared')).toBe('= ()^2');
});

it('offers no function the engine does not know', () => {
  const source = ['parse', 'paper', 'typed']
    .map((file) => readFileSync(`../../crates/applied-formulas/src/${file}.rs`, 'utf8'))
    .join('\n');
  const functions = all.flatMap(({ put }) =>
    [...put.matchAll(/([a-z][a-z\d]*(?: [a-z]+)?)\(/gu)].map(([, name]) => name),
  );
  expect(functions).toContain('stdev');
  expect(functions.filter((name) => !source.includes(`"${name ?? ''}"`))).toEqual([]);
});
