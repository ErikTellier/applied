// The cases of a variables page (docs/specs/variables-pages.md, items 20 and 21), apart from the page.
import { describe, expect, it } from 'vitest';
import type { PageCase } from '../../src/api/lines.js';
import type { Variable } from '../../src/api/variables.js';
import {
  addCase,
  caseInput,
  differs,
  removeCase,
  renameCase,
  setIn,
  useCase,
} from '../../src/ui/variables-page/cases.js';

const length: Variable = {
  id: 7,
  name: 'L',
  kind: 'number',
  ord: 0,
  number: 200,
  unit: 'mm',
  input: '200 mm',
};
const one = (id: number, name: string, inUse: boolean, values: Record<string, string> = {}) =>
  ({ id, page: 3, name, inUse, values }) satisfies PageCase;

const same = [one(1, 'Light', true), one(2, 'Strong', false)];
const apart = [one(1, 'Light', true, { 7: '200 mm' }), one(2, 'Strong', false, { 7: '240 mm' })];

describe('addCase', () => {
  it('makes two of a page that had none, the first in use', () => {
    expect(addCase(3, [])?.cases.cases.map(({ name, inUse }) => [name, inUse])).toEqual([
      ['Case 1', true],
      ['Case 2', false],
    ]);
  });

  it('adds one with the values in use, up to eight', () => {
    expect(addCase(3, apart)?.cases.cases[2]).toEqual({
      name: 'Case 1',
      inUse: false,
      values: { 7: '200 mm' },
    });
    expect(
      addCase(
        3,
        Array.from({ length: 8 }, (_, at) => one(at, String(at), at === 0)),
      ),
    ).toBe(undefined);
  });
});

describe('setIn', () => {
  it('changes a value in one case: the others keep theirs', () => {
    const { cases, lines } = setIn(3, same, length, 2, '240 mm');
    expect(cases.cases.map(({ values }) => values)).toEqual([{ 7: '200 mm' }, { 7: '240 mm' }]);
    expect(lines).toBeUndefined();
  });

  it('makes it the same in all again once no case differs', () => {
    const { cases, lines } = setIn(3, apart, length, 2, '200 mm');
    expect(cases.cases.map(({ values }) => values)).toEqual([{}, {}]);
    expect(lines).toEqual([{ id: 7, input: '200 mm' }]);
  });
});

describe('a case used, named and deleted', () => {
  it('has one in use', () => {
    expect(useCase(3, same, 2).cases.cases.map(({ inUse }) => inUse)).toEqual([false, true]);
  });

  it('refuses a name that is empty or taken', () => {
    expect(renameCase(3, same, 2, ' ')).toBeUndefined();
    expect(renameCase(3, same, 2, 'Light')).toBeUndefined();
    expect(renameCase(3, same, 2, ' Heavy ')?.cases.cases[1]?.name).toBe('Heavy');
  });

  it('leaves no case when one is left, whose values the lines take', () => {
    expect(removeCase(3, apart, 1)).toEqual({
      cases: { page: 3, cases: [] },
      lines: [{ id: 7, input: '240 mm' }],
    });
  });

  it('puts the first in use when the one in use goes', () => {
    const three = [...apart, one(3, 'Middle', false, { 7: '220 mm' })];
    expect(removeCase(3, three, 1).cases.cases.map(({ inUse }) => inUse)).toEqual([true, false]);
  });

  it('asks when a value would be lost, and only then', () => {
    expect(differs(apart, 2)).toBe(true);
    expect(differs(same, 2)).toBe(false);
    expect(differs([...apart, one(3, 'Twin', false, { 7: '240 mm' })], 2)).toBe(false);
  });

  it("reads a case's own value, else the line's", () => {
    expect(caseInput(length, one(2, 'Strong', false, { 7: '240 mm' }))).toBe('240 mm');
    expect(caseInput(length, one(2, 'Strong', false))).toBe('200 mm');
  });
});
