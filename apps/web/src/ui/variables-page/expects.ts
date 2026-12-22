// Where a value is expected in a formula: what a press or an arrow key points at, what is proposed and how a shape is
// put all ask it (docs/specs/formulas-for-people.md, items 2 and 9).
import { masked } from '../../board/formula-pieces.js';

/** Where a value is expected: at the start of a formula, after an operation, a bracket, a separator. */
export const EXPECTS = /(?:[=+\-−*×·/÷^([;<>≤≥]|,\s|(?:^|[^\p{L}\p{N}_])(?:and|or|not))\s*$/u;

/**
 * expectsValue
 *
 * Args:    text: what is typed; caret: where the caret is
 * Returns: whether a value is to come there, in a formula: what a press or an arrow key points at
 */
export const expectsValue = (text: string, caret: number): boolean =>
  text.includes('=') && EXPECTS.test(masked(text).slice(0, caret));
