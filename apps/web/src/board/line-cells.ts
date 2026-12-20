// What a line's cell is read and written as, in the variables pages and the blocks' panels (docs/specs/variables-pages.md,
// items 3 and 5). Apart from lines.ts, which the whiteboard's first script carries.
import type { Variable } from '../api/variables.js';
import { asSeen } from './formula-pieces.js';
import { BARE_NUMBER } from './lines.js';

/** A line's formula as it is read, without its "=" nor the signs its pieces hide. */
export const formulaOf = (line: Variable): string =>
  asSeen(line.typed?.replace(/^=\s*/u, '') ?? line.formula ?? '');

/**
 * typedInput
 *
 * Args:    line: a variable; typed: what was typed in its cell of "Value or formula"; unit: the unit beside
 *          it, the one it has when left out
 * Returns: what to send for it: a number typed alone over a given value keeps that value's unit,
 *          anything else goes as typed
 * Purpose: the cell shows the number in a box with its unit beside, so typing 40 over "10 nF"
 *          means 40 nF; sending "40" alone would make it a plain number and break every formula
 *          that reads it.
 */
export function typedInput(
  line: Variable,
  typed: string,
  unit = line.formula === undefined ? (line.unit ?? '') : '',
): string {
  const text = typed.trim();

  if (
    line.kind === 'number' &&
    !text.startsWith('=') &&
    unit.trim() !== '' &&
    BARE_NUMBER.test(text)
  ) {
    return `${text} ${unit.trim()}`;
  }

  return text;
}

/**
 * apart
 *
 * Args:    input: a value as its cell takes it, "10 nF"
 * Returns: its number and its unit, "" for none; a formula whole
 */
export function apart(input: string): { number: string; unit: string } {
  const [, number, unit] = /^([-+\u2212]?[\d.,]+(?:[eE][-+]?\d+)?) (\S.*)$/u.exec(input) ?? [];
  return number === undefined || unit === undefined
    ? { number: input, unit: '' }
    : { number, unit };
}
