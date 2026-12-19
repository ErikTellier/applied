// The variables page's cells (docs/specs/variables-pages.md, items 3 to 5): the keys between the
// cells, a formula's names, the names proposed while one is typed, and lines copied and pasted.
import { describe, expect, it } from 'vitest';
import {
  applyProposal,
  formulaTokens,
  linesText,
  caseOf,
  columnsOf,
  moveCursor,
  proposals,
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
    expect(moveCursor({ row: 1, column: 3 }, 'ArrowRight', false, 3)).toEqual({
      row: 1,
      column: 3,
    });
    expect(moveCursor({ row: 1, column: 2 }, 'Home', false, 3)).toEqual({ row: 1, column: 0 });
    expect(moveCursor({ row: 1, column: 2 }, 'x', false, 3)).toBeUndefined();
  });

  it('goes with Tab to the next cell one types in, past the result, and on to the next row', () => {
    // From the value, the result is passed: the note
    expect(moveCursor({ row: 0, column: 1 }, 'Tab', false, 2)).toEqual({ row: 0, column: 3 });
    // From the note, the next row's name
    expect(moveCursor({ row: 0, column: 3 }, 'Tab', false, 2)).toEqual({ row: 1, column: 0 });
    // Shift+Tab back
    expect(moveCursor({ row: 1, column: 0 }, 'Tab', true, 2)).toEqual({ row: 0, column: 3 });
    // Not past the last row
    expect(moveCursor({ row: 1, column: 3 }, 'Tab', false, 2)).toEqual({ row: 1, column: 3 });
  });
});

describe('formulaTokens', () => {
  const names = (formula: string): string[] =>
    formulaTokens(formula)
      .filter((token) => token.name)
      .map((token) => token.text);

  it('finds the names, not the functions, the words, nor the unit of a number', () => {
    expect(names('(Vs - Vf) / If')).toEqual(['Vs', 'Vf', 'If']);
    expect(names('1 / sqrt(1 + (f / fc)^2)')).toEqual(['f', 'fc']);
    expect(names('P < 250 mW')).toEqual(['P']);
    expect(names('Supply.Vs * 2')).toEqual(['Supply.Vs']);
    expect(names("'gap-small' * 2")).toEqual(["'gap-small'"]);
    expect(names('isprime(n) for n in 1..50')).toEqual(['n', 'n']);
    expect(names('10 kN per m * L')).toEqual(['L']);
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

describe('proposals', () => {
  it('proposes nothing for the unit after a number', () => {
    expect(proposals('0.5 s', 5, ['speed']).words).toEqual([]);
    expect(proposals('= 2 * s', 7, ['speed']).words[0]).toBe('speed');
  });

  const names = ['Vs', 'Vf', 'If', 'fc'];

  it('proposes the names, then the functions, that begin with the word typed', () => {
    expect(proposals('R = V', 5, names).words).toEqual(['Vs', 'Vf']);
    expect(proposals('g = sq', 6, names).words).toEqual(['sqrt']);
    expect(proposals('g = f', 5, names).words).toEqual(['fc', 'floor']);
    // No word, or a whole one alone
    expect(proposals('R = ', 4, names).words).toEqual([]);
    expect(proposals('R = Vs', 6, names).words).toEqual([]);
  });

  it('puts the word taken in place, a function with its parenthesis', () => {
    const typed = 'g = 1 / sq';
    const proposal = proposals(typed, typed.length, names);
    expect(applyProposal(typed, proposal, 'sqrt')).toEqual({ text: 'g = 1 / sqrt(', caret: 13 });
    expect(applyProposal('R = V - 1', { start: 4, end: 5 }, 'Vs')).toEqual({
      text: 'R = Vs - 1',
      caret: 6,
    });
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
