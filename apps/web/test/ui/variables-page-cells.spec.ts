// The variables page's cells (docs/specs/variables-pages.md, items 3 to 5): the keys between the
// cells, a formula's names, and lines copied and pasted.
import { describe, expect, it } from 'vitest';
import {
  formulaTokens,
  linesText,
  caseOf,
  columnsOf,
  moveCursor,
  readPasted,
  refusalWords,
  rowsInView,
} from '../../src/ui/variables-page/cells.js';

describe('refusalWords', () => {
  it("says a refusal in a person's words, without the entry and field it names", () => {
    expect(refusalWords('variables[0]: input: a colour stays a colour, a number a number')).toBe(
      'A colour stays a colour, a number a number',
    );
    expect(refusalWords('variables[3]: formula: a test needs one')).toBe('A test needs one');
    expect(refusalWords('V and Ω cannot be subtracted')).toBe('V and Ω cannot be subtracted');
  });

  it('leaves a unit or a name first as it is written', () => {
    expect(refusalWords('variables[0]: unit: km/h2 is not a unit')).toBe('km/h2 is not a unit');
    expect(refusalWords('variables[0]: unit: mm2x is not a unit')).toBe('mm2x is not a unit');
  });
});

describe('columnsOf', () => {
  it('has one column a case in place of the value and the result', () => {
    const columns = columnsOf([4, 9]);
    expect(columns).toEqual(['name', 'case:4', 'case:9', 'note']);
    expect(columns.map(caseOf)).toEqual([undefined, 4, 9, undefined]);
    expect(moveCursor({ row: 0, column: 3 }, 'Tab', false, 2, columns)).toEqual({
      row: 1,
      column: 0,
    });
  });
});

describe('moveCursor', () => {
  it('goes between the cells with the arrows, within the page', () => {
    expect(moveCursor({ row: 0, column: 1 }, 'ArrowDown', false, 3)).toEqual({ row: 1, column: 1 });
    expect(moveCursor({ row: 0, column: 1 }, 'ArrowUp', false, 3)).toEqual({ row: 0, column: 1 });
    expect(moveCursor({ row: 2, column: 1 }, 'ArrowDown', false, 3)).toEqual({ row: 2, column: 1 });
    expect(moveCursor({ row: 1, column: 2 }, 'ArrowRight', false, 3)).toEqual({
      row: 1,
      column: 2,
    });
    expect(moveCursor({ row: 1, column: 2 }, 'Home', false, 3)).toEqual({ row: 1, column: 0 });
    expect(moveCursor({ row: 1, column: 2 }, 'x', false, 3)).toBeUndefined();
  });

  it('goes with Tab to the next cell, and on to the next row', () => {
    // From the value, the note
    expect(moveCursor({ row: 0, column: 1 }, 'Tab', false, 2)).toEqual({ row: 0, column: 2 });
    // From the note, the next row's name
    expect(moveCursor({ row: 0, column: 2 }, 'Tab', false, 2)).toEqual({ row: 1, column: 0 });
    // Shift+Tab back
    expect(moveCursor({ row: 1, column: 0 }, 'Tab', true, 2)).toEqual({ row: 0, column: 2 });
    // Not past the last row
    expect(moveCursor({ row: 1, column: 2 }, 'Tab', false, 2)).toEqual({ row: 1, column: 2 });
  });
});

describe('formulaTokens', () => {
  const names = (formula: string): string[] =>
    formulaTokens(formula)
      .filter((token) => token.name)
      .map((token) => token.text);

  it('finds the names, not the functions, the words, nor the unit of a number', () => {
    expect(names('(Vs - Vf) / If')).toEqual(['Vs', 'Vf', 'If']);
    expect(names('Copper + Iron < 900 /min')).toEqual(['Copper', 'Iron']);
    expect(names('1 / fc')).toEqual(['fc']);
    expect(names('1 / sqrt(1 + (f / fc)^2)')).toEqual(['f', 'fc']);
    expect(names('P < 250 mW')).toEqual(['P']);
    expect(names('Supply.Vs * 2')).toEqual(['Supply.Vs']);
    expect(names("'gap-small' * 2")).toEqual(["'gap-small'"]);
    expect(names('isprime(n) for n in 1..50')).toEqual(['n', 'n']);
    expect(names('10 kN per m * L')).toEqual(['L']);
  });

  it("reads a derivative's prime as a prime and a quote after a space as a quoted name", () => {
    expect(names("f'(x) + f'(x)")).toEqual(['f', 'x', 'f', 'x']);
    expect(names("f''(2) + x")).toEqual(['f', 'x']);
    expect(names("'gap-small' + 1")).toEqual(["'gap-small'"]);
    expect(names("f'(x) + 'gap-small' * y")).toEqual(['f', 'x', "'gap-small'", 'y']);
    expect(names("'it''s' + g'(2)")).toEqual(["'it''s'", 'g']);
  });

  it('keeps the whole text, in order', () => {
    const formula = '(Vs - Vf) / If';
    expect(
      formulaTokens(formula)
        .map((token) => token.text)
        .join(''),
    ).toBe(formula);
  });
});

describe('copy and paste', () => {
  it('copies lines as text a person reads, and pastes them back', () => {
    const text = linesText([
      { name: 'Vs', input: '5 V', result: '', note: "The drone's supply" },
      { name: 'R', input: '= (Vs - Vf) / If', result: '150 Ω', note: '' },
    ]);
    expect(text).toBe("Vs\t5 V\t\tThe drone's supply\nR\t= (Vs - Vf) / If\t150 Ω");
    expect(readPasted(text)).toEqual([
      { name: 'Vs', input: '5 V', note: "The drone's supply" },
      { name: 'R', input: '= (Vs - Vf) / If', note: '' },
    ]);
  });

  it('pastes lines typed as the field takes them', () => {
    expect(readPasted('C = 10 nF\r\n\r\nVf < Vs\n')).toEqual([
      { text: 'C = 10 nF' },
      { text: 'Vf < Vs' },
    ]);
  });
});

describe('rowsInView', () => {
  const tens = Array.from({ length: 100 }, () => 10);

  it('draws the rows in view and stands the others for their height', () => {
    expect(rowsInView(tens, 25, 55, new Set())).toEqual([
      { gap: 20 },
      { row: 2 },
      { row: 3 },
      { row: 4 },
      { row: 5 },
      { gap: 940 },
    ]);
  });

  it('draws every row of a short section, and none of one out of view', () => {
    expect(rowsInView([10, 30], -100, 900, new Set())).toEqual([{ row: 0 }, { row: 1 }]);
    expect(rowsInView([10, 30], 500, 900, new Set())).toEqual([{ gap: 40 }]);
  });

  it('keeps the rows asked for wherever they are', () => {
    expect(rowsInView(tens, 0, 15, new Set([50, 99]))).toEqual([
      { row: 0 },
      { row: 1 },
      { gap: 480 },
      { row: 50 },
      { gap: 480 },
      { row: 99 },
    ]);
  });
});
