// What is proposed while a formula is typed (docs/specs/formulas-for-people.md, items 2 to 6): the rows
// and their order, what taking one writes, the function the caret is in; and a number typed with the PC's
// own decimal sign.
import { beforeEach, describe, expect, it } from 'vitest';
import { withPoints } from '../../src/api/typed-numbers.js';
import {
  applyProposal,
  callAt,
  proposals,
  used,
  type Choice,
} from '../../src/ui/variables-page/proposals.js';

const own = (...names: string[]): Choice[] => names.map((name) => ({ name }));
const names = own('Vs', 'Vf', 'If', 'fc');
const words = (text: string, choices: readonly Choice[] = names, caret = text.length): string[] =>
  proposals(text, caret, choices).rows.map(({ name }) => name);

describe('proposals', () => {
  beforeEach(() => {
    // Nothing used yet: the names come in the order they are given
    for (let at = 0; at < 60; at += 1) {
      used(`other ${String(at)}`);
    }
  });

  it('proposes the names, then the functions, that fit the word typed', () => {
    expect(words('R = V')).toEqual(['Vs', 'Vf']);
    expect(words('g = sq')).toEqual(['sqrt']);
    expect(words('g = f')).toEqual(['fc', 'floor']);
  });

  it('puts first those that start so, then those with a word that does, then those that hold it', () => {
    const some = own('Cable length', 'Max cable', 'Subcable', 'Lamp');
    expect(words('= cable', some)).toEqual(['Cable length', 'Max cable', 'Subcable']);
  });

  it("puts this page's names before the functions, and the other pages' after", () => {
    const some: Choice[] = [...own('summit'), { name: 'Arm.sum of loads', page: 'Arm' }];
    expect(words('= sum', some)).toEqual(['summit', 'sum', 'sum of', 'Arm.sum of loads']);
  });

  it('puts the last one used first in its group', () => {
    used('Vf');
    expect(words('= V')).toEqual(['Vf', 'Vs']);
  });

  it("opens where a value is expected, with this page's names alone", () => {
    const some: Choice[] = [...own('A'), { name: 'Arm.L', page: 'Arm' }];

    for (const text of ['=', 'R = ', '= A + ', '= (', '= max(A; ', '= A > ']) {
      expect(words(text, some), text).toEqual(['A']);
    }

    expect(words('', some)).toEqual([]);
    expect(words('= A ', some)).toEqual([]);
  });

  it('puts what the arrows bring first, and writes it its own way', () => {
    const some: Choice[] = [
      { name: '12 × 3', put: ' 12 * 3', worth: '36', lead: true },
      ...own('Area'),
    ];
    expect(words('=', some)).toEqual(['12 × 3', 'Area']);
    const row = proposals('=', 1, some).rows[0];
    expect(row && applyProposal('=', proposals('=', 1, some), row).text).toBe('= 12 * 3');
  });

  it('proposes nothing for a word that is whole, nor for the unit after a number', () => {
    expect(words('R = Vs')).toEqual([]);
    expect(words('0.5 s', own('speed'))).toEqual([]);
    expect(words('= 2 * s', own('speed'))[0]).toBe('speed');
    // A longer word may be a name: it is shown, and not taken by Tab
    const after = proposals('= 2 spe', 7, own('speed'));
    expect(after.rows.map(({ name }) => name)).toEqual(['speed']);
    expect(after.ready).toBe(false);
  });

  it('finds a function by its name in Excel, French or English', () => {
    expect(words('= somm', [])).toEqual(['sum']);
    expect(words('= arrondi', [])).toEqual(['round', 'floor', 'ceil']);
  });

  it('finds a name of several words from any of its spaces', () => {
    const several = proposals('= Copper pl', 11, own('Copper plates', 'plug'));
    expect(several.rows.map(({ name }) => name)).toEqual(['Copper plates']);
    expect(several.start).toBe(2);
  });

  it('finds a name among 20 000 within a frame', () => {
    const many = own(...Array.from({ length: 20_000 }, (_, at) => `Line ${String(at)}`));
    proposals('= Line 1999', 11, many);
    const start = performance.now();
    expect(words('= Line 1999', many)[0]).toBe('Line 1999');
    expect(performance.now() - start).toBeLessThan(50);
  });

  it('puts the word taken in place, a function with its bracket', () => {
    const typed = 'g = 1 / sq';
    const row = { name: 'sqrt', isFunction: true };
    expect(applyProposal(typed, proposals(typed, typed.length, names), row)).toEqual({
      text: 'g = 1 / sqrt(',
      caret: 13,
    });
    expect(applyProposal('= sq(4)', { start: 2, end: 4 }, row)).toEqual({
      text: '= sqrt(4)',
      caret: 7,
    });
    expect(applyProposal('R = V - 1', { start: 4, end: 5 }, { name: 'Vs' })).toEqual({
      text: 'R = Vs - 1',
      caret: 6,
    });
  });
});

describe('callAt', () => {
  const at = (text: string, commas = true): string | undefined => {
    const inside = callAt(text, text.length, commas);
    return inside && `${inside.of.name} ${String(inside.value)}`;
  };

  it('says the function and the value typed', () => {
    expect(at('= round(')).toBe('round 0');
    expect(at('= round(A * (2 + 3); ')).toBe('round 1');
    expect(at('= max(1; min(2; 3')).toBe('min 1');
    expect(at('= max(1; min(2; 3); ')).toBe('max 2');
    expect(at('= SOMME(1; ')).toBe('sum 1');
    expect(at('= (1 + ')).toBeUndefined();
    expect(at('= round(2)')).toBeUndefined();
  });

  it('reads a comma as the PC writes its numbers', () => {
    expect(at('= round(2,5', true)).toBe('round 1');
    expect(at('= round(2,5', false)).toBe('round 0');
    expect(at('= round(2, 5', false)).toBe('round 1');
  });
});

describe('withPoints', () => {
  it('turns a decimal comma into a point where the PC writes one, letter for letter', () => {
    expect(withPoints('= 2,5 * 4', true)).toBe('= 2.5 * 4');
    expect(withPoints('= max(2,5; 3)', true)).toBe('= max(2.5; 3)');
    expect(withPoints('= max(2, 5)', true)).toBe('= max(2, 5)');
    expect(withPoints('= 25 000,5', true)).toBe('= 25 000.5');
    expect(withPoints('= x2,5', true)).toBe('= x2,5');
    expect(withPoints('= 2,5 * 4', false)).toBe('= 2,5 * 4');
  });
});
