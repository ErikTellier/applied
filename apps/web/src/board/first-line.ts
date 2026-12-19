// What an object is called by its text (docs/specs/layers-and-modes.md): its first line, without the marks
// of a block that calculates (docs/specs/formulas.md), which are characters no font draws.

// The kinds of a block's lines, and the tones of its words (packages/contracts, board.rich-text.ts)
const MARKS = /[\u{E001}-\u{E017}]/gu;

/**
 * firstLine
 *
 * Args:    text: an object's
 * Returns: its first line as it reads, "" for none
 */
export const firstLine = (text: string): string => (text.split('\n')[0] ?? '').replace(MARKS, '');
