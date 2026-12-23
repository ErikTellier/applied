// Surfaces read as the server wrote them: the shared fixture, which crates/applied-contracts/src/surface.rs writes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readPlot } from '../src/board.plot.js';
import { LINE_PLOT, parseLines, writeLines } from '../src/board.rich-text.js';
import {
  isEntered,
  readSurface,
  SURFACE_HEAD,
  turnedSurface,
  turnOf,
} from '../src/board.surface.js';

const { text } = JSON.parse(
  readFileSync(new URL('../fixtures/surfaces.json', import.meta.url), 'utf8'),
) as { text: string };

const three = (from: Float32Array | undefined, at: number): number[] =>
  Array.from(from?.subarray(3 * at, 3 * at + 3) ?? []);

function near(own: number[], meant: number[], digits = 3): void {
  expect(own).toHaveLength(meant.length);
  own.forEach((value, at) => {
    expect(value).toBeCloseTo(meant[at] ?? NaN, digits);
  });
}

describe('readSurface', () => {
  const surface = readSurface(text);

  it('reads the turn, the axes and their titles', () => {
    expect(surface).toMatchObject({
      entered: false,
      ends: [
        [-1, 3],
        [0, 0.25],
        [-2.5, 80],
      ],
      equal: false,
      titles: ['U (V)', '', 'P(W)'],
    });
    near([...(surface?.turn ?? [])], [0.52, 0.52], 2);
  });

  it('reads heights over their floor, a hole and the cuts', () => {
    const part = surface?.parts[0];
    expect(part).toMatchObject({ color: 0, placed: false, side: 3, name: 'U²/R' });
    near(three(part?.spots, 1), [0.5, 0, 0.5]);
    // A box past the box is still told
    near(three(part?.spots, 5), [1, 0.5, 2]);
    near(three(part?.faces, 0), [0, 0, 1], 6);
    near(three(part?.faces, 1), [-0.6, 0, 0.8], 1);
    expect(three(part?.spots, 4)[0]).toBeNaN();
    expect(Array.from(part?.cuts.edges ?? [])).toEqual([1, 2, 3]);
    near(Array.from(part?.cuts.shares ?? []), [0.25, 0.5, 0.5]);
    const ends = part?.cuts.ends ?? new Float32Array();
    near([ends[2] ?? NaN, ends[5] ?? NaN, ends[8] ?? NaN, ends[17] ?? NaN], [0.5, -1, 0.1, 0.2]);
    expect([ends[11], ends[14]]).toEqual([NaN, NaN]);
  });

  it('reads one placed by two letters', () => {
    const part = surface?.parts[1];
    expect(part).toMatchObject({ color: 1, placed: true, joined: [true, false], side: 2 });
    expect(part?.net).toEqual([0, 1 / 12, 0.5, 0.25]);
    near(three(part?.spots, 1), [1, 0.25, 0]);
    near(three(part?.faces, 0), [0, 0, -1], 6);
    near(three(part?.faces, 3), [0, 0.6, -0.8], 1);
  });

  it('is turned without the rest being touched', () => {
    const turned = turnedSurface(text, -1, 0.3, true);
    expect(turned.slice(SURFACE_HEAD)).toBe(text.slice(SURFACE_HEAD));
    near(turnOf(turned), [2 * Math.PI - 1, 0.3], 2);
    expect([isEntered(turned), isEntered(text)]).toEqual([true, false]);
    expect(readSurface(turned)?.parts).toEqual(surface?.parts);
    // Told again as it was read, it is the same: a turn saved does not drift
    expect(turnedSurface(turned, ...turnOf(turned), true)).toBe(turned);
    near(turnOf(turnedSurface(text, 0, 9, false)), [0, Math.PI / 2], 6);
  });

  it('refuses what is no surface, as a plot refuses it', () => {
    expect(readSurface('')).toBeUndefined();
    expect(readSurface('hello')).toBeUndefined();
    expect(readSurface(text.slice(0, 80))).toBeUndefined();
    expect(readPlot(text)).toBeUndefined();
  });

  it('is a line of its own, written back as it was', () => {
    const lines = parseLines(`\u{E001}Wave\n\u{E008}${text}`);
    expect(lines[1]).toMatchObject({ kind: LINE_PLOT, set: text });
    expect(writeLines(lines)).toBe(`\u{E001}Wave\n\u{E008}${text}`);
  });
});
