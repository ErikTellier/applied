// The formulas among the words of a text as the API gives them (docs/specs/formulas-for-people.md, items 35 and 36):
// one made, or made again otherwise, is answered as what the text is to hold; nothing else changes until a text
// that holds it is saved.
import { post } from './blocks.js';
import { isRecord } from './lines.js';
import { withPoints } from './typed-numbers.js';

/**
 * TextFormulaAsked
 *
 * Usage:  the page its text is on; what is typed, its name with it ("= Q = V*S"); the formula it takes the place of
 *         (`of`), which it is but for what is given here; the parts shown, as a block's; whether it is only written;
 *         the unit its result is shown in and whether units are left out.
 */
export interface TextFormulaAsked {
  page: number;
  input?: string;
  of?: number;
  shown?: number;
  written?: boolean;
  unit?: string | null;
  loose?: boolean;
}

/**
 * makeTextFormula
 *
 * Args:    asked: TextFormulaAsked
 * Returns: what a text holds of it (POST /v1/text-formulas); throws its refusal's message
 */
export async function makeTextFormula(asked: TextFormulaAsked): Promise<string> {
  const { input } = asked;
  const answer = await post('/v1/text-formulas', {
    ...asked,
    ...(input === undefined ? {} : { input: withPoints(input) }),
  });

  if (typeof answer['text'] !== 'string') {
    throw new Error('This formula was not kept.');
  }

  return answer['text'];
}

/**
 * TextFormula
 *
 * Usage:  a formula of a text as its field shows it: what to type to have it, the line it calculates.
 */
export interface TextFormula {
  input: string;
  line?: number;
}

/**
 * readTextFormula
 *
 * Args:    run: its number
 * Returns: it (GET /v1/text-formulas/{run}), undefined for one this project does not know
 */
export async function readTextFormula(run: number): Promise<TextFormula | undefined> {
  const response = await fetch(`/v1/text-formulas/${String(run)}`);
  const answer: unknown = response.ok ? await response.json() : undefined;

  return isRecord(answer) && typeof answer['input'] === 'string'
    ? {
        input: answer['input'],
        ...(typeof answer['line'] === 'number' ? { line: answer['line'] } : {}),
      }
    : undefined;
}
