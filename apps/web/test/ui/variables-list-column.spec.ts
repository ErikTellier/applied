// A list kept on a variables page (docs/specs/plots-and-algebra.md, item 24): read from its formula,
// written back from its column, filled by a column pasted from a spreadsheet, drawn as a spark line.
import { describe, expect, it } from 'vitest';

import { parseResult } from '../../src/api/lines.js';

import {
  cellNumber,
  listInput,
  literalList,
  localValues,
  pastedColumn,
  sparkPoints,
} from '../../src/ui/variables-page/list-column.js';

describe('a list kept on a variables page', () => {
  it('is read from a formula that is numbers alone', () => {
    expect(literalList('[12.1, 11.8, 12.6] s', false)).toEqual({
      values: ['12.1', '11.8', '12.6'],
      unit: 's',
    });
    expect(literalList('= [1; 2; 3]', false)).toEqual({ values: ['1', '2', '3'], unit: '' });
    expect(literalList('[]')).toEqual({ values: [], unit: '' });
    // Calculated lists are formulas, edited as such
    expect(literalList('[k^2, k = 1..10]')).toBeUndefined();
    expect(literalList('Times * 2')).toBeUndefined();
    expect(literalList(undefined)).toBeUndefined();
  });

  it('is read and shown as a PC that writes 2,5 writes it', () => {
    expect(literalList('[12,1; 11,8; 13] s', true)).toEqual({
      values: ['12.1', '11.8', '13'],
      unit: 's',
    });
    expect(literalList('[1, 2]', true)).toEqual({ values: ['1', '2'], unit: '' });
    expect(localValues(['12.1', '13'], true)).toEqual(['12,1', '13']);
    expect(localValues(['12.1'], false)).toEqual(['12.1']);
  });

  it('is written back from its column', () => {
    expect(listInput({ values: ['12.1', '', '11,8', ' 13 '], unit: 's' })).toBe(
      '[12.1, 11.8, 13] s',
    );
    expect(listInput({ values: ['1'], unit: '' })).toBe('[1]');
  });

  it('takes a column of numbers pasted from a spreadsheet', () => {
    expect(pastedColumn('12,1\r\n11,8\r\n1 250,5\r\n')).toEqual(['12.1', '11.8', '1250.5']);
    expect(pastedColumn('1\n\n2\n')).toEqual(['1', '2']);
    // One value, or words among them, are pasted as they always were
    expect(pastedColumn('12')).toBeUndefined();
    expect(pastedColumn('12\nfast')).toBeUndefined();
    expect(cellNumber('−3')).toBe('-3');
    expect(cellNumber('2e3')).toBe('2e3');
    expect(cellNumber('abc')).toBeUndefined();
  });

  it('draws its values as a spark line, the largest at the top', () => {
    expect(sparkPoints([1, 3, 2], 40, 10)).toBe('0.0,10.0 20.0,0.0 40.0,5.0');
    expect(sparkPoints([5, 5], 40, 10)).toBe('0.0,5.0 40.0,5.0');
    expect(sparkPoints([], 40, 10)).toBe('');
  });
});

describe('a result of a list or a function', () => {
  it('keeps the first values, the count and the letters', () => {
    expect(
      parseResult({
        text: '[1, 2, … 5 values]',
        list: { count: 5, values: [1, 2, 'x'], tests: false },
      })?.list,
    ).toEqual({ count: 5, values: [1, 2], tests: false });
    expect(
      parseResult({ text: 'Function of x', function: { letters: ['x'], order: 1 } })?.function,
    ).toEqual({
      letters: ['x'],
      order: 1,
    });
    expect(parseResult({ text: '12' })?.list).toBeUndefined();
  });
});
