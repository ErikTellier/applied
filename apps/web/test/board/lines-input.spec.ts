// What a value's cell sends when something is typed over it (docs/specs/variables-pages.md,
// item 3): a number typed alone over a given value keeps that value's unit.
import { typedInput } from '../../src/board/line-cells.js';
import { describe, expect, it } from 'vitest';
import type { Variable } from '../../src/api/variables.js';

const capacitor: Variable = {
  id: 1,
  name: 'C',
  kind: 'number',
  ord: 0,
  number: 10,
  unit: 'nF',
  input: '10 nF',
};

describe('typedInput', () => {
  it('keeps the unit of a given value when a number is typed alone', () => {
    expect(typedInput(capacitor, '40')).toBe('40 nF');
    expect(typedInput(capacitor, ' 1,5 ')).toBe('1,5 nF');
    expect(typedInput(capacitor, '-0.5')).toBe('-0.5 nF');
    expect(typedInput(capacitor, '2e3')).toBe('2e3 nF');
  });

  it('sends as typed a value with its own unit, a formula or a word', () => {
    expect(typedInput(capacitor, '40 µF')).toBe('40 µF');
    expect(typedInput(capacitor, '= Rf * 2')).toBe('= Rf * 2');
    expect(typedInput(capacitor, 'Rf * 2')).toBe('Rf * 2');
  });

  it('adds nothing to a plain number, a formula or a colour', () => {
    const plain: Variable = { id: 3, name: 'N', kind: 'number', ord: 0, number: 10, input: '10' };
    expect(typedInput(plain, '12')).toBe('12');
    expect(typedInput({ ...capacitor, formula: 'Rf * 2' }, '12')).toBe('12');
    expect(typedInput({ id: 2, name: 'Primary', kind: 'colour', ord: 0 }, '#2563EB')).toBe(
      '#2563EB',
    );
  });
});
