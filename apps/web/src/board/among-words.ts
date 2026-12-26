// A formula typed among the words of a text (docs/specs/formulas-for-people.md, items 35 and 36): what its editor opens
// with, and what the text is given once it is ended. Apart from the desk (blocks.ts), which the whiteboard's first
// script carries: this comes with the first Alt+=.
import { RUN_END, splitRuns } from '@applied/contracts/rich-text';
import { makeTextFormula, readTextFormula, type TextFormulaAsked } from '../api/text-formulas.js';
import { isFormula, typedOf, type Among, type BlockDesk, type BlockDraft } from './blocks.js';
import { boardVariables } from './variables.js';

/**
 * amongDraft
 *
 * Args:    key: the brick whose text is open; among: the formula, or the words it takes the place of
 * Returns: what its editor opens with: a formula's own, its name first; the words selected, to calculate
 */
export async function amongDraft(key: string, among: Among): Promise<BlockDraft> {
  const { of, typed = '' } = among;
  const known = of === undefined ? undefined : await readTextFormula(of);
  const line = known?.line === undefined ? undefined : boardVariables.byId(known.line);

  return {
    key,
    line,
    name: '',
    input: known?.input ?? `= ${typed.trim()}`,
    unit: line?.unit ?? '',
    loose: line?.loose === true,
    was: { text: '', rich: false },
    // Its line by its number: one just made may not be among those the page has read
    among: known?.line === undefined ? among : { ...among, line: known.line },
  };
}

/**
 * amongText
 *
 * Args:    draft: what was typed; among: where; page: the page its text is on
 * Returns: what the text holds of it, "" for a formula emptied, undefined when nothing is to change
 */
export async function amongText(
  draft: BlockDraft,
  { of, typed = '' }: Among,
  page: number,
): Promise<string | undefined> {
  const input = typedOf(draft);

  if (['', '='].includes(input)) {
    return of === undefined && typed === '' ? undefined : '';
  }

  return makeTextFormula({
    page,
    input,
    ...(of === undefined ? {} : { of }),
    ...(isFormula(input) ? { unit: draft.unit.trim() === '' ? null : draft.unit.trim() } : {}),
    ...(draft.loose || draft.line?.loose === true ? { loose: draft.loose } : {}),
  });
}

/**
 * changeAmong
 *
 * Args:    desk: the board's blocks; key: the object whose text holds the formula; run: its number; change: what it is to
 *          be otherwise
 * Returns: once the text holds it so, one step of the history; a refusal is thrown
 */
export async function changeAmong(
  desk: BlockDesk,
  key: string,
  run: number,
  change: Omit<TextFormulaAsked, 'page' | 'of'>,
): Promise<void> {
  const made = await makeTextFormula({ page: desk.host.page(), of: run, ...change });
  const text = desk.host.fieldsOf(key)?.text ?? '';
  let at = 0;
  const next = splitRuns(text).map((part) => {
    const end = typeof part === 'string' ? at + part.length : text.indexOf(RUN_END, at) + 1;
    const whole = text.slice(at, end);
    at = end;
    return typeof part !== 'string' && part.id === run ? made : whole;
  });
  desk.host.write(key, next.join(''), true);
}
