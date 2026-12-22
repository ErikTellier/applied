// A plot read as the server wrote it: the shared fixture, which crates/applied-contracts/src/plot.rs writes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPlot } from '../src/board.plot.js';
import { LINE_PLOT, parseLines, writeLines } from '../src/board.rich-text.js';

const [fixture, drawn, round] = JSON.parse(
  readFileSync(new URL('../fixtures/plots.json', import.meta.url), 'utf8'),
) as [
  { text: string; x: number[]; y: number[]; curves: number[][][] },
  { text: string },
  { text: string },
];

describe('readPlot', () => {
  it('reads the axes, the units and each stretch', () => {
    const plot = readPlot(fixture.text);
    expect(plot).toMatchObject({ x: fixture.x, y: fixture.y, xTitle: 's', yTitle: 'm/s' });
    expect(plot?.names).toEqual(['', 'f(t)']);
    expect(plot?.marks).toEqual([
      { x: -10, y: 1.5, curve: 1, exact: ['-√100', ''] },
      { x: 10, y: -0.25, curve: undefined },
    ]);
    expect(plot?.curves).toHaveLength(2);
    plot?.curves.forEach((curve, i) => {
      curve.forEach((points, j) => {
        points.forEach((value, k) => {
          expect(value).toBeCloseTo(fixture.curves[i]?.[j]?.[k] ?? NaN, 3);
        });
      });
    });
  });

  it('reads how each curve is drawn, and the places named', () => {
    const { text, ...said } = drawn;
    const plot = readPlot(text);
    expect(plot).toMatchObject(said);
    expect(plot?.names).toEqual(['', '', 'y = 2x']);
    // A dot alone is kept, a line of one point is not
    expect(plot?.curves.map((curve) => curve[0]?.length)).toEqual([4, 2, 4]);
  });

  it('reads the part a round plot asks for, and what fills a region', () => {
    const { text, ...said } = round;
    expect(readPlot(text)).toMatchObject({ ...said, xTitle: '', yTitle: '' });
    expect(readPlot(fixture.text)).not.toHaveProperty('focus');
  });

  it('refuses what is no plot', () => {
    expect(readPlot('')).toBeUndefined();
    expect(readPlot('hello')).toBeUndefined();
  });

  it('is a line of its own, written back as it was', () => {
    const text = `\u{E001}Wave\n\u{E008}${fixture.text}`;
    const lines = parseLines(text);
    expect(lines[1]).toMatchObject({ kind: LINE_PLOT, text: '', set: fixture.text });
    expect(writeLines(lines)).toBe(text);
  });
});
