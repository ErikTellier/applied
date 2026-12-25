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
    // One letter finds a function by its name, not by what it is ("valeur absolue")
    expect(words('R = V')).toEqual(['Vs', 'Vf', 'var', 'values']);
    expect(words('g = sq')).toEqual(['sqrt', 'squared']);
    expect(words('g = f')).toEqual(['fc', 'filter', 'floor', 'factor']);
  });

  it('finds the parts of a complex number in both languages', () => {
    // Each once, though the palette has them too
    expect(words('g = conjug')).toEqual(['conj']);
    expect(words('g = imagin').toSorted()).toEqual(['i', 'im']);
  });

  it('puts first those that start so, then those with a word that does, then those that hold it', () => {
    const some = own('Cable length', 'Max cable', 'Subcable', 'Lamp');
    expect(words('= cable', some)).toEqual(['Cable length', 'Max cable', 'Subcable']);
  });

  it("puts this page's names before the functions, and the other pages' after", () => {
    const some: Choice[] = [...own('summit'), { name: 'Arm.sum of loads', page: 'Arm' }];
    expect(words('= sum', some)).toEqual(['summit', 'sum', 'cumsum', 'sum of', 'Arm.sum of loads']);
  });

  it('puts the last one used first in its group', () => {
    used('Vf');
    expect(words('= V').slice(0, 2)).toEqual(['Vf', 'Vs']);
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
    expect(words('= somm', [])).toEqual(['sum', 'cumsum', 'sum of']);
    expect(words('= arrondi', [])).toEqual(['round', 'floor', 'ceil']);
  });

  it('finds a function or a shape by what it is, in English and French, with or without accents', () => {
    const first = (text: string): string | undefined => words(text, [])[0];
    expect(first('= area')).toBe('int');
    expect(first('= aire')).toBe('int');
    expect(first('= dérivée')).toBe('derive');
    expect(first('= derivee')).toBe('derive');
    expect(first('= percentile')).toBe('quantile');
    expect(first('= limite')).toBe('limit');
    expect(words('= nabla', [])).toEqual(['grad', 'div', 'curl']);
    // The word that found it is said
    expect(proposals('= aire', 6, []).rows[0]?.note).toBe('aire: Integral, with its bounds');
  });

  it('finds the list functions and the tests of hypotheses in English and French', () => {
    const found = (text: string): string[] => words(`= ${text}`, []);
    expect(found('trier')).toContain('sort');
    expect(found('sans doublons')).toEqual(['unique']);
    expect(found('filtrer')).toContain('filter');
    expect(found('somme cumulée')).toEqual(['cumsum']);
    // A word typed whole first, then those that go on from it
    expect(found('somme')).toEqual(['sum', 'sum of', 'cumsum']);
    expect(found('différences')).toEqual(['diff']);
    expect(found('test de student')).toEqual(['ttest']);
    expect(found('khi deux')).toEqual(expect.arrayContaining(['chi2', 'chi2test']));
    expect(found('valeur p')).toEqual(['pvalue']);
  });

  it('leaves the letter of a range as it is', () => {
    const typed = '= int(x; x = ..)';
    expect(proposals(typed, 7, own('x0', 'x1')).rows).toEqual([]);
    expect(proposals('= x', 3, own('x0', 'x1')).rows).toHaveLength(2);
  });

  it('finds one by several words', () => {
    for (const [text, name] of [
      ['= standard dev', 'stdev'],
      ['= écart ty', 'stdev'],
      ['= 2 * racine carr', 'sqrt'],
      ['= moyenne pond', 'weighted mean'],
      ['= x au carré', 'squared'],
    ] as const) {
      const found = proposals(text, text.length, []);
      expect(found.rows[0]?.name, text).toBe(name);
      expect(text.slice(found.start), text).toMatch(/^(?:standard|écart|racine|moyenne|au) /);
    }
  });

  it("keeps the page's own names first", () => {
    expect(words('= area', own('Area of the wing'))).toEqual(['Area of the wing', 'int']);
  });

  it('finds a name of several words from any of its spaces', () => {
    const several = proposals('= Copper pl', 11, own('Copper plates', 'plug'));
    expect(several.rows.map(({ name }) => name)).toEqual(['Copper plates']);
    expect(several.start).toBe(2);
  });

  it('reads 20 000 names once, then for each letter typed only those that fit', () => {
    // Counted, not timed: the time is the PC's as much as the code's
    let read = 0;
    const many = Array.from({ length: 20_000 }, (_, at): Choice => {
      const name = `Line ${String(at)}`;
      return {
        get name() {
          read += 1;
          return name;
        },
      };
    });
    proposals('= Line 1999', 11, many);
    expect(read).toBeLessThan(20_200);
    read = 0;
    expect(words('= Line 1999', many)[0]).toBe('Line 1999');
    expect(read).toBeLessThan(200);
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
    expect(at('= filter(Times; ')).toBe('filter 1');
    expect(at('= diff(')).toBe('diff 0');
    expect(at('= ttest(A; ')).toBe('ttest 1');
    expect(at('= (1 + ')).toBeUndefined();
    expect(at('= round(2)')).toBeUndefined();
    expect(at('= weighted mean(A; ')).toBe('weighted mean 1');
  });

  it('says nothing of a function under a large sign with its range', () => {
    expect(callAt('= int(x; x = 0..1)', 7)).toBeUndefined();
    expect(callAt('= sum(k; k = 1..4)', 7)).toBeUndefined();
    expect(callAt('= sum(max(1; 2); k = 1..4)', 11)?.of.name).toBe('max');
  });

  it("does not take a derivative's prime for the opening of a quoted name", () => {
    expect(at("= f'(max(1; ")).toBe('max 1');
    expect(at("= f''(max(1; ")).toBe('max 1');
    expect(at("= 'gap-small' + max(1; ")).toBe('max 1');
    expect(at("= f'(2) + 'a(b' + max(1; ")).toBe('max 1');
    expect(at("= 'it''s' + max(1; ")).toBe('max 1');
    // Inside a quoted name, the brackets say nothing
    expect(at("= max(1; 'it''s(")).toBe('max 1');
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
