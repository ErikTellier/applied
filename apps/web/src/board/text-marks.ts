// What a text draws that is no letter (docs/specs/one-simple-app.md, items 23 and 24): a checkbox's square, ticked or
// not, and the pale ground a link stands on. Their shapes are said once here for the GPU, which draws each as one
// quad whose edge it works out itself (board-glyphs.ts), and for the HTML texts and the editor, which draw the same
// as SVG; the server's thumbnails have the same figures (lettering.rs).
import { CHECK_SIDE, LINK_PAD, LINK_TALL } from './text-layout.js';

/** The colours of the marks, indexes in BRICK_COLORS: grey for what is still to do or gone, blue for the others. */
export const MARK_GREY = 1;
export const MARK_BLUE = 2;

/**
 * What a quad of the glyphs is, above its colour in its u0 (text-glyphs.ts): MARK_STEP times one of these; a letter
 * or a rule is 0.
 */
export const MARK_STEP = 256;
export const MARK_GROUND = 1;
export const MARK_EMPTY = 2;
export const MARK_TICKED = 3;

/** How much of its colour a link's ground shows. */
export const GROUND_ALPHA = 0.12;

/** The corners' radius of a square, a share of its side, and of a link's ground, a share of its height. */
export const SQUARE_ROUND = 0.2;
export const GROUND_ROUND = 0.2;

/** The line of an empty square, a share of its side. */
export const SQUARE_LINE = 0.09;

/** The tick: its three points in a square of side 1, and its line's thickness. It is a hole in the square. */
export const TICK = [
  [0.25, 0.52],
  [0.43, 0.7],
  [0.76, 0.32],
] as const;
export const TICK_LINE = 0.12;

// The outline of the tick's line, its corner sharp
const TICK_PATH = 'M.2076.5624.4331.7879.8053.3593.7147.2807.4269.6121.2924.4776Z';

/**
 * checkSquare
 *
 * Args:    ticked: whether it is; size: its line's font size, in CSS pixels
 * Returns: a checkbox's square as SVG, in the colour of the element it is put in
 */
export function checkSquare(ticked: boolean, size: number): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  const inset = ticked ? 0 : SQUARE_LINE / 2;
  const side = 1 - 2 * inset;
  const round = SQUARE_ROUND - inset;
  const straight = side - 2 * round;
  const arc = (x: number, y: number): string =>
    `a${String(round)} ${String(round)} 0 0 1 ${String(x * round)} ${String(y * round)}`;
  const box = `M${String(inset + round)} ${String(inset)}h${String(straight)}${arc(1, 1)}v${String(straight)}${arc(-1, 1)}h${String(-straight)}${arc(-1, -1)}v${String(-straight)}${arc(1, -1)}Z`;

  svg.setAttribute('viewBox', '0 0 1 1');
  svg.setAttribute('width', String(size * CHECK_SIDE));
  svg.setAttribute('height', String(size * CHECK_SIDE));
  svg.setAttribute('class', ticked ? 'text-check text-check-done' : 'text-check');
  path.setAttribute('d', ticked ? box + TICK_PATH : box);
  path.setAttribute('fill-rule', 'evenodd');
  path.setAttribute('fill', ticked ? 'currentColor' : 'none');

  if (!ticked) {
    path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', String(SQUARE_LINE));
  }

  svg.append(path);
  return svg;
}

/**
 * linkPiece
 *
 * Args:    words: those the link shows; web: whether it is a web address; gone: whether what it led to was deleted;
 *          colour: of a colour's index, as CSS has it (BRICK_TEXT_COLORS)
 * Returns: the link as an element, its sizes shares of the font's
 */
export function linkPiece(
  words: string,
  { web, gone }: { web: boolean; gone: boolean },
  colour: (index: number) => string,
): HTMLSpanElement {
  const piece = document.createElement('span');
  piece.className = `text-link${web ? ' text-link-web' : ''}${gone ? ' text-link-gone' : ''}`;
  piece.style.color = colour(gone ? MARK_GREY : MARK_BLUE);

  if (!web) {
    piece.style.setProperty('--link-pad', `${String(LINK_PAD)}em`);
    piece.style.setProperty('--link-tall', `${String(LINK_TALL)}em`);
    piece.style.setProperty('--link-round', `${String(LINK_TALL * GROUND_ROUND)}em`);
    piece.style.setProperty('--link-ground', `${String(GROUND_ALPHA * 100)}%`);
  }

  const said = document.createElement('span');
  said.textContent = words;
  piece.append(said);
  return piece;
}
