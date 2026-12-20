// What an object is called by its text (docs/specs/layers-and-modes.md): its first line, without the marks
// of a block that calculates (docs/specs/formulas.md), which are characters no font draws, and with the formulas among
// its words as they are typed.
import { withoutRuns } from '@applied/contracts/rich-text';

// The kinds of a block's lines, and the tones of its words (packages/contracts, board.rich-text.ts)
const MARKS = /[\u{E001}-\u{E017}]/gu;

/**
 * firstLine
 *
 * Args:    text: an object's
 * Returns: its first line as it reads, "" for none
 */
export const firstLine = (text: string): string =>
  withoutRuns(text.split('\n')[0] ?? '').replace(MARKS, '');
