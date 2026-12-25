// What an object is called by its text (docs/specs/layers-and-modes.md): its first line, without the marks
// of a block that calculates (docs/specs/formulas.md), which are characters no font draws, and with the formulas among
// its words as they are typed.
import { gridPlain } from '@applied/contracts/grid';
import { withoutRuns } from '@applied/contracts/rich-text';

// A formula set as on paper: its mark and the places of its signs, before what was typed
const SET_PLACES = /^\u{E004}[^\u{E005}]*\u{E005}/u;

// A plot: its points are no words
const PLOT_LINE = /^\u{E008}.*$/u;

// A checkbox before its line's words
const CHECK = /^\s*- \[[ x]\] /u;

// The kinds of a block's lines, and the tones of its words (packages/contracts, board.rich-text.ts)
const MARKS = /[\u{E001}-\u{E017}]/gu;

/**
 * firstLine
 *
 * Args:    text: an object's
 * Returns: its first line as it reads, "" for none
 */
export const firstLine = (text: string): string =>
  withoutRuns(
    (gridPlain(text).split('\n')[0] ?? '')
      .replace(PLOT_LINE, 'Plot')
      .replace(SET_PLACES, '')
      .replace(CHECK, ''),
  ).replace(MARKS, '');
