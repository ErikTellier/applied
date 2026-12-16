// A rich text (docs/specs/rich-text.md): a brick's text read as a small Markdown, one style a line.
// A line is a title ("# "), a bullet ("- ") or a divider ("---" alone), and its text may be wrapped
// whole in `**…**` (bold), `__…__` (underlined), `~~…~~` (struck through), `_…_` (italic) and
// `` `…` `` (mono), nested in that order (docs/specs/inspector-looks.md, item 16). Nothing else is read, so an asterisk inside a line stays an asterisk. The text is stored as it is typed, and the
// lines are a pure function of it, written once here and once in Rust
// (crates/applied-contracts/src/rich_text.rs): the page that lays a text out and the server that
// draws its thumbnails read it alike. The shared fixtures (fixtures/rich-text.json) hold the cases
// both test suites check.

import { SHAPE_FRAME } from './board.brick.js';

/** A line drawn as typed, at the brick's size and alignment. */
export const LINE_PLAIN = 0;

/** A title: bold, one size up, centred ("# "). */
export const LINE_TITLE = 1;

/** A bullet: a "•" and a hanging indent ("- "). */
export const LINE_BULLET = 2;

/** A divider: a rule across the text box ("---" alone), with no text. */
export const LINE_DIVIDER = 3;

/**
 * RichLine
 *
 * Usage:  one line of a rich text: its kind (LINE_*), its faces and its text, the markers taken
 *         away. A title is drawn bold whatever its `bold`, which only says how it is written.
 */
export interface RichLine {
  kind: number;
  bold: boolean;
  underline: boolean;
  strike: boolean;
  italic: boolean;
  mono: boolean;
  text: string;
}

/**
 * hasRichText
 *
 * Args:    shape: a brick's
 * Returns: whether its text may be rich: a box's, a free text's and a frame's title may; a stroke,
 *          an image and an icon have no text to style
 */
export function hasRichText(shape: number): boolean {
  return shape <= SHAPE_FRAME;
}

// The markers, as typed
const TITLE_MARKER = '# ';
const BULLET_MARKER = '- ';
const DIVIDER = '---';
const BOLD = '**';
const UNDERLINE = '__';
const STRIKE = '~~';
const ITALIC = '_';
const MONO = '`';

/**
 * parseLines
 *
 * Args:    text: a rich brick's text
 * Returns: its lines, one per '\n'-separated line ("" gives one plain empty line)
 * Purpose: what the layouts and the thumbnails draw a rich text from
 */
export function parseLines(text: string): RichLine[] {
  return text.split('\n').map(parseLine);
}

/**
 * writeLines
 *
 * Args:    lines: a rich text's lines
 * Returns: their text: each line's kind marker, then its `**`, `__`, `~~`, `_` and `` ` ``
 *          wrappers in that order around a non-empty text, the lines joined by '\n'
 * Purpose: the editor's keys write a line's new style back into the text; writeLines(parseLines(t))
 * is t for every text
 */
export function writeLines(lines: readonly RichLine[]): string {
  return lines.map(writeLine).join('\n');
}

/**
 * isRichMarker
 *
 * Args:    line: a line as typed
 * Returns: whether it starts with "# " or "- ", or is "---": typing it makes a brick rich
 */
export function isRichMarker(line: string): boolean {
  return line.startsWith(TITLE_MARKER) || line.startsWith(BULLET_MARKER) || line === DIVIDER;
}

/**
 * richPlain
 *
 * Args:    text: a rich brick's text
 * Returns: the text with its markers taken away, each line's text alone (a divider an empty line)
 * Purpose: what a search or a preview bar measures
 */
export function richPlain(text: string): string {
  return parseLines(text)
    .map((line) => line.text)
    .join('\n');
}

// One line: its kind from its marker, then its wrappers peeled off from the outside in
function parseLine(line: string): RichLine {
  if (line === DIVIDER) {
    return {
      kind: LINE_DIVIDER,
      bold: false,
      underline: false,
      strike: false,
      italic: false,
      mono: false,
      text: '',
    };
  }

  let kind = LINE_PLAIN;
  let rest = line;

  if (rest.startsWith(TITLE_MARKER)) {
    kind = LINE_TITLE;
    rest = rest.slice(TITLE_MARKER.length);
  } else if (rest.startsWith(BULLET_MARKER)) {
    kind = LINE_BULLET;
    rest = rest.slice(BULLET_MARKER.length);
  }

  const bold = wrapped(rest, BOLD);
  rest = bold ? unwrap(rest, BOLD) : rest;
  // Two underscores before one: `___x___` is underlined and italic
  const underline = wrapped(rest, UNDERLINE);
  rest = underline ? unwrap(rest, UNDERLINE) : rest;
  const strike = wrapped(rest, STRIKE);
  rest = strike ? unwrap(rest, STRIKE) : rest;
  const italic = wrapped(rest, ITALIC);
  rest = italic ? unwrap(rest, ITALIC) : rest;
  const mono = wrapped(rest, MONO);
  rest = mono ? unwrap(rest, MONO) : rest;

  return { kind, bold, underline, strike, italic, mono, text: rest };
}

// One line written back: a divider alone, else its marker and the wrappers of a non-empty text
function writeLine(line: RichLine): string {
  if (line.kind === LINE_DIVIDER) {
    return DIVIDER;
  }

  let text = line.text;

  if (text !== '') {
    text = line.mono ? MONO + text + MONO : text;
    text = line.italic ? ITALIC + text + ITALIC : text;
    text = line.strike ? STRIKE + text + STRIKE : text;
    text = line.underline ? UNDERLINE + text + UNDERLINE : text;
    text = line.bold ? BOLD + text + BOLD : text;
  }

  if (line.kind === LINE_TITLE) {
    return TITLE_MARKER + text;
  }

  return line.kind === LINE_BULLET ? BULLET_MARKER + text : text;
}

// Whether the text is wrapped whole in the marker, with one character inside at least
function wrapped(text: string, marker: string): boolean {
  return text.length > marker.length * 2 && text.startsWith(marker) && text.endsWith(marker);
}

function unwrap(text: string, marker: string): string {
  return text.slice(marker.length, text.length - marker.length);
}
