// A text folded for the search (docs/specs/notebook.md, after step 4): lower case, the Latin
// letters' accents taken away ("Réunion" and "reunion" alike), æ, œ and ß written out, and the
// combining marks dropped, so a word is found however it was accented. The server folds the
// pages' titles and the bricks' texts the same way (crates/applied-contracts/src/fold.rs); the
// shared fixtures (fixtures/fold.json) hold both sides to the same folds.

// Each base letter and the letters folded to it, lower case
const ACCENTED: readonly (readonly [string, string])[] = [
  ['a', 'àáâãäåāăą'],
  ['c', 'çćĉċč'],
  ['d', 'ďđð'],
  ['e', 'èéêëēĕėęě'],
  ['g', 'ĝğġģ'],
  ['h', 'ĥħ'],
  ['i', 'ìíîïĩīĭįı'],
  ['j', 'ĵ'],
  ['k', 'ķ'],
  ['l', 'ĺļľŀł'],
  ['n', 'ñńņňŉ'],
  ['o', 'òóôõöøōŏő'],
  ['r', 'ŕŗř'],
  ['s', 'śŝşš'],
  ['t', 'ţťŧ'],
  ['u', 'ùúûüũūŭůűų'],
  ['w', 'ŵ'],
  ['y', 'ýÿŷ'],
  ['z', 'źżž'],
  ['ae', 'æ'],
  ['oe', 'œ'],
  ['ss', 'ß'],
  ['th', 'þ'],
];

const FOLDS = new Map<string, string>();

for (const [base, letters] of ACCENTED) {
  for (const letter of letters) {
    FOLDS.set(letter, base);
  }
}

// Whether a code point is a combining mark (U+0300 to U+036F), dropped
function isMark(code: number): boolean {
  return code >= 0x300 && code <= 0x36f;
}

// One character folded: its lower case, each of its letters folded, its marks dropped
function foldChar(char: string): string {
  let folded = '';

  for (const letter of char.toLowerCase()) {
    if (!isMark(letter.codePointAt(0) ?? 0)) {
      folded += FOLDS.get(letter) ?? letter;
    }
  }

  return folded;
}

/**
 * foldText
 *
 * Args:    text: any
 * Returns: the text as the search compares it: lower case, Latin accents taken away, æ, œ, ß
 *          and þ written out, combining marks dropped
 */
export function foldText(text: string): string {
  let folded = '';

  for (const char of text) {
    folded += foldChar(char);
  }

  return folded;
}

/**
 * foundIn
 *
 * Args:    text: a title or a brick's text; words: what was typed
 * Returns: where the words lie in the text, as UTF-16 indexes [start, end), folded both alike;
 *          undefined when the text does not hold them (or the words fold to nothing)
 * Purpose: a search's result shows the words it matched, in the text as written
 */
export function foundIn(text: string, words: string): [number, number] | undefined {
  const wanted = foldText(words.trim());

  if (wanted === '') {
    return undefined;
  }

  // The folded text, and for each of its UTF-16 units the index of the character it came from
  let folded = '';
  const from: number[] = [];
  let index = 0;

  for (const char of text) {
    const part = foldChar(char);
    folded += part;

    from.push(...new Array<number>(part.length).fill(index));

    index += char.length;
  }

  const at = folded.indexOf(wanted);

  if (at < 0) {
    return undefined;
  }

  const last = from[at + wanted.length - 1] ?? index;
  let end = last + String.fromCodePoint(text.codePointAt(last) ?? 0).length;

  // The marks over the last letter go with it
  while (end < text.length && isMark(text.charCodeAt(end))) {
    end += 1;
  }

  return [from[at] ?? 0, end];
}
