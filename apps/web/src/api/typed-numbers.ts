// The numbers a person types (docs/specs/formulas-for-people.md, item 18): where the PC writes 2,5, a
// comma between two digits is decimal everywhere, max(2,5) included, as in an Excel of that country. The
// server reads one way of writing for all, with a point, which formulas are stored in: what is typed is
// turned into it on its way there, letter for letter, so that a fault is still where the server says.

/** Whether this PC writes a comma between a number's units and its tenths. */
export const comma = new Intl.NumberFormat().formatToParts(1.5).some(({ value }) => value === ',');

/**
 * withPoints
 *
 * Args:    text: a value or a formula as typed; decimal: whether the comma is this PC's decimal sign
 * Returns: it with a point in each number, as long as it was
 */
export function withPoints(text: string, decimal = comma): string {
  // Not within a name, nor the second comma of "1,2,3"
  return decimal ? text.replace(/(?<![\p{L}\p{N}_.,])(\d+),(?=\d)/gu, '$1.') : text;
}

/**
 * withLocal
 *
 * Args:    text: a value, a formula or a result as the server writes it, with points; decimal: whether the
 *          comma is this PC's decimal sign
 * Returns: it as this PC writes numbers, as long as it was: withPoints gives it back
 */
export function withLocal(text: string, decimal = comma): string {
  // Most texts have no point: a project's lines are thousands of them, read at once
  return decimal && text.includes('.')
    ? text.replace(/(?<![\p{L}\p{N}_.,])(\d+)\.(?=\d)/gu, '$1,')
    : text;
}

/** Whether a comma separates the values of a function on this PC, beside ";". */
export const commaSeparates = !comma;

/** The most letters of a request the browser still sends once the page is gone: 64 kB for all of them. */
export const KEEPALIVE_MAX = 30_000;
