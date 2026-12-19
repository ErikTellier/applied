// The pieces of a formula typed (docs/specs/formulas-for-people.md, items 12 and 13): a value without a name,
// or whose title others have too, stands in the text as what it shows ("12") between signs no one sees, which
// say which it is. The text is thus one string everywhere, in the field, on its way to the server and in the
// clipboard. The engine reads and writes the same signs (crates/applied-formulas/src/lex.rs).

// What opens the piece of a line, and closes any; what opens that of a box that is no line yet
const LINE_PIECE = '\u2060';
const BRICK_PIECE = '\u206F';
const FIGURES = '\u2061\u2062\u2063\u2064';
// How many figures an id has, always the same
const DIGITS = 16;

const PIECES = /([\u2060\u206F])([\u2061-\u2064]{16})([^\u2060\u206F]*)\u2060/gu;
const UNSEEN = /[\u2060-\u2064\u206F]/gu;

/**
 * FormulaPiece
 *
 * Usage:  a piece found in a formula typed: where it starts and ends, what it stands for (a line, or the
 *         brick of a box that is none yet) by its id, and what it shows.
 */
export interface FormulaPiece {
  start: number;
  end: number;
  kind: 'line' | 'brick';
  id: number;
  shown: string;
}

/**
 * pieceOf
 *
 * Args:    kind: what it stands for; id: its id; shown: what it shows
 * Returns: the piece, as a formula typed holds it
 */
export function pieceOf(kind: FormulaPiece['kind'], id: number, shown: string): string {
  let figures = '';
  let rest = id;

  for (let at = 0; at < DIGITS; at += 1) {
    figures = FIGURES.charAt(rest % 4) + figures;
    rest = Math.floor(rest / 4);
  }

  return (kind === 'line' ? LINE_PIECE : BRICK_PIECE) + figures + asSeen(shown) + LINE_PIECE;
}

/** The pieces of a formula typed, in order. */
export const piecesIn = (text: string): FormulaPiece[] =>
  [...text.matchAll(PIECES)].map(
    ({ 0: whole, 1: opens, 2: figures = '', 3: shown = '', index }) => ({
      start: index,
      end: index + whole.length,
      kind: opens === BRICK_PIECE ? 'brick' : 'line',
      id: Array.from(figures).reduce((id, figure) => id * 4 + FIGURES.indexOf(figure), 0),
      shown,
    }),
  );

/** A formula typed as it is seen: without the signs its pieces hide. */
export const asSeen = (text: string): string => text.replace(UNSEEN, '');

/**
 * masked
 *
 * Args:    text: a formula typed
 * Returns: it as long as it was, each piece a run of one sign no word has: what a piece shows ("Width (old)")
 *          says nothing of the formula
 */
export const masked = (text: string): string =>
  text.replace(PIECES, (piece) => LINE_PIECE.repeat(piece.length));

/**
 * tidied
 *
 * Args:    text: a formula after an edit
 * Returns: it without what an edit left of a piece it cut: signs that say nothing any more
 */
export function tidied(text: string): string {
  let kept = '';
  let at = 0;

  for (const { start, end } of piecesIn(text)) {
    kept += asSeen(text.slice(at, start)) + text.slice(start, end);
    at = end;
  }

  return kept + asSeen(text.slice(at));
}

/**
 * wholeRange
 *
 * Args:    text: a formula typed; start, end: a selection, or a caret
 * Returns: the same over whole pieces: a caret inside one goes to its nearest side
 */
export function wholeRange(text: string, start: number, end: number): [number, number] {
  let [from, to] = [start, end];

  for (const piece of piecesIn(text)) {
    const inside = (at: number): boolean => at > piece.start && at < piece.end;

    if (start === end && inside(start)) {
      const side = start - piece.start < piece.end - start ? piece.start : piece.end;
      return [side, side];
    }

    from = inside(from) ? piece.start : from;
    to = inside(to) ? piece.end : to;
  }

  return [from, to];
}
