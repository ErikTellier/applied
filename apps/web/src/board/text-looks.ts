// What a brick's look asks of its text past its font (docs/specs/inspector-looks.md, items 13 to 17),
// as its layout reads it (text-layout.ts): the space added between its letters, its capitals, its
// place from top to bottom and the most lines it shows. The text typed is never changed: its case is
// given to what is drawn and measured alone, so the HTML texts, the glyphs and the boxes that hug it
// agree, and the server does the same (lettering.rs).
import type { TextCase, VerticalAlign } from '@applied/contracts/style-more';
import type { Measure } from './text-layout.js';

// A letter or a figure, or an accent joined to the letter before it: what a word is made of, as the
// server reads it (Rust's is_alphanumeric)
const IN_WORD = /[\p{Alphabetic}\p{N}\u0300-\u036f]/u;

/**
 * drawnCase
 *
 * Args:    text: as typed; how: its case, undefined for as typed
 * Returns: the text as it is drawn: in capitals, in small letters, or each word's first letter in
 *          capital, the others left as typed (an apostrophe is inside its word, a hyphen is not)
 */
export function drawnCase(text: string, how: TextCase | undefined): string {
  switch (how) {
    case undefined:
      return text;
    case 'upper':
      return text.toUpperCase();
    case 'lower':
      return text.toLowerCase();
    case 'title': {
      let drawn = '';
      let inside = false;

      for (const character of text) {
        const letter = IN_WORD.test(character);
        drawn += letter && !inside ? character.toUpperCase() : character;
        inside = letter || (inside && (character === "'" || character === '’'));
      }

      return drawn;
    }
  }
}

/**
 * spacedMeasure
 *
 * Args:    measure: the font's widths; spacing: the space added after each letter but a line's last,
 *          in percent of the size, undefined for none
 * Returns: the widths with it, at a size of 1 as the font's are
 */
export function spacedMeasure(measure: Measure, spacing: number | undefined): Measure {
  if (spacing === undefined) {
    return measure;
  }

  return (text, face) =>
    measure(text, face) + (Math.max(Array.from(text).length - 1, 0) * spacing) / 100;
}

/**
 * placedDown
 *
 * Args:    vertical: a text's place, undefined for its middle; room, block: the height it lies in
 *          and its lines' together, in board units
 * Returns: how far its middle is below its room's, 0 for a text that fills it
 */
export function placedDown(
  vertical: VerticalAlign | undefined,
  room: number,
  block: number,
): number {
  const left = Math.max(room - block, 0) / 2;
  return vertical === 'top' ? -left : vertical === 'bottom' ? left : 0;
}
