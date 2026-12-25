// A rich text (docs/specs/rich-text.md): a brick's text read as a small Markdown, one style a line.
// A line is a title ("# "), a bullet ("- ") or a divider ("---" alone), and its text may be wrapped
// whole in `**…**` (bold), `__…__` (underlined), `~~…~~` (struck through), `_…_` (italic) and
// `` `…` `` (mono), nested in that order (docs/specs/inspector-looks.md, item 16). Nothing else is read, so an asterisk inside a line stays an asterisk. The text is stored as it is typed, and the
// lines are a pure function of it, written once here and once in Rust
// (crates/applied-contracts/src/rich_text.rs): the page that lays a text out and the server that
// draws its thumbnails read it alike. The shared fixtures (fixtures/rich-text.json) hold the cases
// both test suites check.
//
// A block that calculates (docs/specs/formulas.md, Storing) is written in three kinds of lines more: its
// name, its formula and its result, each marked by a character of Unicode's private use at its start,
// which nobody types, so every text made before reads as it did. Their words may be in a tone, a
// character of the same kind before them: a colour of the theme, up to the one that gives the line's
// own colour back. A tone has no width.
//
// A formula set as on paper (docs/specs/formulas-for-people.md, item 30) is one kind more: its letters and
// rules placed (board.set-formula.ts), then, after a mark of their own, the line as it was typed, which is
// its text for a search, a copy and a reader.
//
// A formula among the words of any line (the same spec, items 35 and 36) is one run of it: a mark, the number of the
// formula on the server, its places, the mark before its text, the text, and a mark that ends it. It counts for one
// letter: it is wrapped, cut, copied and deleted whole.
//
// A checkbox ("- [ ] ", "- [x] " once ticked) is a kind of line more, and a link among the words a run too
// (docs/specs/one-simple-app.md, items 23 to 25): to a page, an object or a value by its id, or to a web address.
// The words kept in a link to an id are those it was last drawn with: the server writes them again whenever what it
// leads to is renamed, changes or goes (crates/applied-server/src/text_links.rs). A numbered line is a plain one
// that starts with its number: only the editor knows of it, so that every text written before is drawn as it was.

import { SHAPE_FRAME } from './board.brick.js';

/** A line drawn as typed, at the brick's size and alignment. */
export const LINE_PLAIN = 0;

/** A title: bold, one size up, centred ("# "). */
export const LINE_TITLE = 1;

/** A bullet: a "•" and a hanging indent ("- "). */
export const LINE_BULLET = 2;

/** A divider: a rule across the text box ("---" alone), with no text. */
export const LINE_DIVIDER = 3;

/** A block's name: bold. */
export const LINE_NAME = 4;

/** A block's formula: in grey, the names it reads in their tone. */
export const LINE_FORMULA = 5;

/** A block's result: bold, one size up. */
export const LINE_RESULT = 6;

/** A formula set as on paper. */
export const LINE_SET = 7;

/** A plot (board.plot.ts), which fills its block. */
export const LINE_PLOT = 8;

/** A line to do: an empty square and a hanging indent ("- [ ] "). */
export const LINE_TODO = 9;

/** One done: its square ticked, its words in grey ("- [x] "). */
export const LINE_DONE = 10;

/**
 * isBlockLine
 *
 * Args:    kind: a line's
 * Returns: whether it is one of a block's, which the server writes: no style, no marker is typed in it
 */
export const isBlockLine = (kind: number): boolean => kind >= LINE_NAME && kind <= LINE_PLOT;

/**
 * isCheckLine
 *
 * Args:    kind: a line's
 * Returns: whether it starts with a checkbox, ticked or not
 */
export const isCheckLine = (kind: number): boolean => kind === LINE_TODO || kind === LINE_DONE;

/** The colour a formula's line is in, an index in BRICK_COLORS: grey. */
export const FORMULA_COLOR = 1;

// The markers of a block's lines, by kind from LINE_NAME
const BLOCK_MARKERS = '\u{E001}\u{E002}\u{E003}\u{E004}\u{E008}';

/** What a plot starts with in a text. */
export const PLOT_MARK = '\u{E008}';

/** What a formula set starts with in a text. */
export const SET_MARK = '\u{E004}';

// Between a formula's places and its text
const SET_TEXT = '\u{E005}';

// The tone that gives a line's own colour back; those after it are the theme's colours 1 to 7
const TONE = 0xe010;

/** What a formula among the words starts with, and what ends it. */
export const RUN_MARK = '\u{E006}';
export const RUN_END = '\u{E007}';

const RUNS =
  /\u{E006}([\u{E100}-\u{F0FF}]{3})([^\u{E005}-\u{E007}]*)\u{E005}([^\u{E006}\u{E007}]*)\u{E007}/gu;

// The characters that write a run's number, the first of them and how many there are
const NUMBER = 0xe100;
const NUMBERS = 4096;

// What the places of a run start with when it is a link, then a letter for what it leads to
const LINK = '\u{E009}';
const LINK_KINDS = { p: 'page', o: 'object', v: 'value', w: 'web' } as const;
const LINK_LETTERS = { page: 'p', object: 'o', value: 'v', web: 'w' } as const;
// After the letter, once what it led to was deleted
const GONE = '-';

/**
 * TextLink
 *
 * Usage:  what a link among the words leads to: a page, an object or a value by the run's id, or a web address
 *         (`url`, the run's id being 0); `gone` once what it led to was deleted.
 */
export interface TextLink {
  kind: 'page' | 'object' | 'value' | 'web';
  url?: string;
  gone?: boolean;
}

/**
 * TextRun
 *
 * Usage:  a formula among the words of a line: its number on the server, its letters and rules
 *         (board.set-formula.ts) and what it reads as, typed. Or a link: the id it leads to, no letters placed, the
 *         words it shows.
 */
export interface TextRun {
  id: number;
  set: string;
  text: string;
  link?: TextLink;
}

// The places of a run read as a link's; undefined for a formula's
function readLink(places: string): TextLink | undefined {
  const kind = places.startsWith(LINK)
    ? LINK_KINDS[places.charAt(1) as keyof typeof LINK_KINDS]
    : undefined;

  if (kind === undefined) {
    return undefined;
  }

  return kind === 'web'
    ? { kind, url: places.slice(2) }
    : { kind, ...(places.charAt(2) === GONE ? { gone: true } : {}) };
}

/**
 * writeLink
 *
 * Args:    link: what it leads to; id: the page's, the object's or the value's, 0 for a web address; text: the
 *          words it shows
 * Returns: the link as a text holds it, which splitRuns reads back
 */
export function writeLink(link: TextLink, id: number, text: string): string {
  const end = link.kind === 'web' ? (link.url ?? '') : link.gone === true ? GONE : '';
  // Its words are on one line, and hold none of the characters that mark
  const words = text.replace(/[\n\u{E000}-\u{F8FF}]/gu, ' ');
  return writeRun({ id, set: LINK + LINK_LETTERS[link.kind] + end, text: words });
}

/**
 * webAddress
 *
 * Args:    text: words
 * Returns: them when they are one web address, http or https alone; undefined otherwise
 */
export function webAddress(text: string): string | undefined {
  return /^https?:\/\/[^\s\u{E000}-\u{F8FF}]+$/iu.test(text) && URL.canParse(text)
    ? text
    : undefined;
}

// The most letters an address shows
const ADDRESS_SHOWN = 48;

/**
 * linkWords
 *
 * Args:    run: a link
 * Returns: the words it is drawn with: its own; an address that was not given any is shown without its "https://",
 *          and cut
 */
export function linkWords(run: TextRun): string {
  if (run.link?.kind !== 'web' || run.text !== run.link.url) {
    return run.text;
  }

  const bare = Array.from(run.text.replace(/^https?:\/\/(?:www\.)?/iu, '').replace(/\/$/u, ''));
  return bare.length > ADDRESS_SHOWN
    ? `${bare.slice(0, ADDRESS_SHOWN - 1).join('')}…`
    : bare.join('');
}

/**
 * splitRuns
 *
 * Args:    text: a line's, or several lines'
 * Returns: its words and its formulas, in their order, no words empty
 */
export function splitRuns(text: string): (string | TextRun)[] {
  if (!text.includes(RUN_MARK)) {
    return text === '' ? [] : [text];
  }

  const parts: (string | TextRun)[] = [];
  let at = 0;

  for (const found of text.matchAll(RUNS)) {
    if (found.index > at) {
      parts.push(text.slice(at, found.index));
    }

    const [whole, number = '', set = '', typed = ''] = found;
    const id = Array.from(number).reduce(
      (sum, one) => sum * NUMBERS + (one.codePointAt(0) ?? NUMBER) - NUMBER,
      0,
    );
    const link = readLink(set);
    const run: TextRun = { id, set, text: typed };

    if (link) {
      run.link = link;
    }

    parts.push(run);
    at = found.index + whole.length;
  }

  if (at < text.length) {
    parts.push(text.slice(at));
  }

  return parts;
}

/**
 * writeRun
 *
 * Args:    run: a formula among the words
 * Returns: it as a text holds it, which splitRuns reads back
 */
export function writeRun({ id, set, text }: TextRun): string {
  const number = [NUMBERS * NUMBERS, NUMBERS, 1]
    .map((unit) => String.fromCodePoint(NUMBER + (Math.floor(id / unit) % NUMBERS)))
    .join('');
  return `${RUN_MARK}${number}${set}${SET_TEXT}${text}${RUN_END}`;
}

/**
 * withoutRuns
 *
 * Args:    text: a text
 * Returns: it with each formula among its words as it is typed
 */
export function withoutRuns(text: string): string {
  return text.includes(RUN_MARK) ? text.replace(RUNS, '$3') : text;
}

const TONES = /[\u{E010}-\u{E017}]/gu;

/**
 * toneOf
 *
 * Args:    character: one of a rich line
 * Returns: the colour it gives what follows, an index in BRICK_COLORS (0 for the line's own);
 *          undefined for a character drawn
 */
export function toneOf(character: string): number | undefined {
  const at = (character.codePointAt(0) ?? 0) - TONE;
  return at >= 0 && at < 8 ? at : undefined;
}

/**
 * untoned
 *
 * Args:    text: a rich line's
 * Returns: the characters it draws, its tones taken away, a formula among them as it is typed
 */
export function untoned(text: string): string {
  return withoutRuns(text).replace(TONES, '');
}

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
  /** A formula's letters and rules (board.set-formula.ts) for LINE_SET, a plot's points (board.plot.ts)
   * for LINE_PLOT. */
  set?: string | undefined;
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
const TODO_MARKER = '- [ ] ';
const DONE_MARKER = '- [x] ';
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
    .map((line) => untoned(line.text))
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

  // A block's lines are written by the server: nothing in them is a wrapper
  const block = line === '' ? -1 : BLOCK_MARKERS.indexOf(line.charAt(0));

  if (block >= 0) {
    const kind = LINE_NAME + block;
    const cut = kind === LINE_PLOT ? line.length : kind === LINE_SET ? line.indexOf(SET_TEXT) : -1;

    return {
      kind,
      bold: false,
      underline: false,
      strike: false,
      italic: false,
      mono: false,
      text: line.slice(Math.max(cut, 0) + 1),
      ...(cut < 0 ? {} : { set: line.slice(1, cut) }),
    };
  }

  let kind = LINE_PLAIN;
  let rest = line;

  if (rest.startsWith(TITLE_MARKER)) {
    kind = LINE_TITLE;
    rest = rest.slice(TITLE_MARKER.length);
  } else if (rest.startsWith(TODO_MARKER) || rest.startsWith(DONE_MARKER)) {
    kind = rest.startsWith(TODO_MARKER) ? LINE_TODO : LINE_DONE;
    rest = rest.slice(TODO_MARKER.length);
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

/**
 * markerOf
 *
 * Args:    kind: a line's
 * Returns: what is typed at its start to have it, "" for a plain line, a divider and a block's
 */
export function markerOf(kind: number): string {
  switch (kind) {
    case LINE_TITLE:
      return TITLE_MARKER;
    case LINE_BULLET:
      return BULLET_MARKER;
    case LINE_TODO:
      return TODO_MARKER;
    case LINE_DONE:
      return DONE_MARKER;
    default:
      return '';
  }
}

// One line written back: a divider alone, else its marker and the wrappers of a non-empty text
function writeLine(line: RichLine): string {
  if (line.kind === LINE_DIVIDER) {
    return DIVIDER;
  }

  if (isBlockLine(line.kind)) {
    const places =
      line.set === undefined ? '' : line.set + (line.kind === LINE_PLOT ? '' : SET_TEXT);
    return BLOCK_MARKERS.charAt(line.kind - LINE_NAME) + places + line.text;
  }

  let text = line.text;

  if (text !== '') {
    text = line.mono ? MONO + text + MONO : text;
    text = line.italic ? ITALIC + text + ITALIC : text;
    text = line.strike ? STRIKE + text + STRIKE : text;
    text = line.underline ? UNDERLINE + text + UNDERLINE : text;
    text = line.bold ? BOLD + text + BOLD : text;
  }

  return markerOf(line.kind) + text;
}

// Whether the text is wrapped whole in the marker, with one character inside at least
function wrapped(text: string, marker: string): boolean {
  return text.length > marker.length * 2 && text.startsWith(marker) && text.endsWith(marker);
}

function unwrap(text: string, marker: string): string {
  return text.slice(marker.length, text.length - marker.length);
}
