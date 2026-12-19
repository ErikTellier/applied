// @vitest-environment jsdom
// The columns of a variables page (src/ui/variables-page/column-widths.ts): as wide as what they hold, the
// notes under their lines when there is too little room, and the widths set by hand kept by page.
import { afterEach, describe, expect, it } from 'vitest';
import type { Variable } from '../../src/api/variables.js';
import {
  columnsIn,
  fittedWidths,
  keepWidths,
  keptWidths,
} from '../../src/ui/variables-page/column-widths.js';

const line = (name: string, input: string, formula?: string): Variable =>
  ({
    id: 1,
    kind: 'number',
    name,
    line: name,
    input,
    ...(formula === undefined ? {} : { formula, result: { text: '12 mm' } }),
  }) as unknown as Variable;

afterEach(() => {
  localStorage.clear();
});

describe('fittedWidths', () => {
  it('grows with the longest name and the longest formula, its result beside it', () => {
    const short = fittedWidths([line('L', '2 m')]);
    const named = fittedWidths([line('L', '2 m'), line('Length of the second beam', '2 m')]);
    const long = 'Length * Width * Height * Density * Gravity + Load';
    const written = fittedWidths([line('L', long, long)]);
    expect(named.name).toBeGreaterThan(short.name);
    expect(named.value).toBe(short.value);
    expect(written.value).toBeGreaterThan(short.value);
  });
});

describe('columnsIn', () => {
  const fitted = { name: 130, value: 280 };

  it('gives the note what is left, or puts it under its line', () => {
    expect(columnsIn(640, fitted)).toEqual({ name: 130, value: 280, under: false });
    expect(columnsIn(420, fitted).under).toBe(true);
  });

  it('takes the widths set by hand, and keeps the table in its place', () => {
    expect(columnsIn(640, fitted, { name: 200 })).toEqual({ name: 200, value: 280, under: false });
    const wide = columnsIn(640, fitted, { name: 5000, value: 5000 });
    expect(wide.name + wide.value).toBeLessThanOrEqual(640);
  });
});

describe('keepWidths', () => {
  it('keeps them by page, and forgets those fitted again', () => {
    keepWidths(4, { name: 180 });
    expect(keptWidths(4)).toEqual({ name: 180 });
    expect(keptWidths(5)).toEqual({});
    keepWidths(4, {});
    expect(keptWidths(4)).toEqual({});
  });
});
