// The steps a result offers (docs/specs/plots-and-algebra.md, item 37): by its kind, and only what is calculated.
import { describe, expect, it } from 'vitest';
import type { LineResult } from '../../src/api/lines.js';
import type { BlockDesk } from '../../src/board/blocks.js';
import { drawnAgain, nextSteps, takeStep } from '../../src/board/next-steps.js';

const formulas = (result: Partial<LineResult>): string[] =>
  nextSteps({ result: { text: '', ...result } }).map(({ formula }) => formula('A'));

describe('nextSteps', () => {
  it('sums up a list, its spread and its order only from two values', () => {
    const list = { count: 3, values: [4, 1, 3], tests: false };
    expect(formulas({ list })).toEqual([
      '= mean(A)',
      '= sum(A)',
      '= median(A)',
      '= stdev(A)',
      '= sort(A)',
    ]);
    expect(formulas({ list: { ...list, count: 5 } }).slice(-2)).toEqual([
      '= histogram(A)',
      '= boxplot(A)',
    ]);
    expect(formulas({ list: { ...list, count: 1 } })).toEqual([
      '= mean(A)',
      '= sum(A)',
      '= median(A)',
    ]);
    expect(formulas({ list: { ...list, count: 0 } })).toEqual([]);
    expect(formulas({ list: { ...list, tests: true } })).toEqual([]);
  });

  it('draws and derives a function of one letter, four times at most, and gives its table', () => {
    expect(formulas({ function: { letters: ['x'], order: 0 } })).toEqual([
      '= plot(A)',
      "= A'",
      '= integrate(A)',
      '= solve(A = 0)',
      '= series(A)',
      '= A([0..5])',
    ]);
    expect(formulas({ function: { letters: ['x'], order: 4 } })).toEqual([
      '= plot(A)',
      '= integrate(A)',
      '= solve(A = 0)',
      '= series(A)',
      '= A([0..5])',
    ]);
    // One of two letters has a surface
    expect(formulas({ function: { letters: ['x', 'y'], order: 0 } })).toEqual(['= plot3d(A)']);
    expect(formulas({ function: { letters: ['x', 'y', 'z'], order: 0 } })).toEqual([]);
  });

  it('goes on from an answer of the algebra: derived, solved, rewritten', () => {
    const answer = { set: '', typed: '2 * x', solution: false };
    expect(formulas({ answer, function: { letters: ['x'], order: 0 } })).toEqual([
      '= plot(A)',
      '= derive(A)',
      '= integrate(A)',
      '= solve(A = 0)',
      '= simplify(A)',
      '= expand(A)',
      '= factor(A)',
    ]);
    expect(formulas({ answer, function: { letters: ['x', 'y'], order: 0 } })).toEqual([
      '= plot3d(A)',
      '= simplify(A)',
      '= expand(A)',
      '= factor(A)',
    ]);
    expect(formulas({ answer: { ...answer, solution: true } })).toEqual([]);
  });

  it('solves an equation only written, in its own block', () => {
    const [solve] = nextSteps({ formula: '= x^2 + x = 3', result: { text: '', written: true } });
    expect(solve).toMatchObject({ label: 'Solve', own: '= solve(x^2 + x = 3)' });
    expect(nextSteps({ formula: '= a = b = c', result: { text: '', written: true } })).toEqual([]);
    expect(formulas({ written: true })).toEqual([]);
  });

  it('solves no range between brackets, but what has brackets on both sides', () => {
    const labels = (formula: string) =>
      nextSteps({ formula, result: { text: '', written: true } }).map(({ label }) => label);
    expect(labels('= product(k; k = 1..5)')).toEqual([]);
    expect(labels('= f(g(x)) = h(x)')).toEqual(['Solve']);
  });

  it('calculates from then on an equation somebody made only written, and gives the board its keys', () => {
    const set = vi.fn(() => Promise.resolve(true));
    const close = vi.fn();
    const desk = { set, host: { close } } as unknown as BlockDesk;

    for (const step of nextSteps({ formula: '= x = 3', result: { text: '', written: true } })) {
      takeStep(desk, 'a', step, new Map());
    }

    expect(set).toHaveBeenCalledWith([
      { key: 'a', change: { input: '= solve(x = 3)', written: false } },
    ]);
    expect(close).toHaveBeenCalledOnce();
  });

  it('offers nothing under a number, a fault, or no result', () => {
    expect(formulas({ value: 3 })).toEqual([]);
    expect(formulas({ error: 'No', list: { count: 2, values: [1, 2], tests: false } })).toEqual([]);
    expect(nextSteps(undefined)).toEqual([]);
  });
});

describe('drawnAgain', () => {
  it('gives a sample its next seed, with the separators it has', () => {
    expect(drawnAgain('sample(normal(0, 1), 100)')).toBe('= sample(normal(0, 1), 100, 1)');
    expect(drawnAgain('sample(normal(0,5; 1); 100; 4)')).toBe('= sample(normal(0,5; 1); 100; 5)');
  });

  it('leaves what is no sample alone', () => {
    expect(drawnAgain('mean(sample(normal(0, 1), 100))')).toBeUndefined();
    expect(drawnAgain('sample(A, 5) + sample(B, 5)')).toBeUndefined();
    expect(drawnAgain('sample(A, 5, n)')).toBeUndefined();
    expect(drawnAgain(undefined)).toBeUndefined();
  });

  it('is offered first', () => {
    const list = { count: 100, values: [1, 2], tests: false };
    const [first] = nextSteps({ formula: 'sample(A, 100)', result: { text: '', list } });
    expect(first).toMatchObject({ label: 'Draw again', own: '= sample(A, 100, 1)' });
  });
});
