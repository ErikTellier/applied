// A rich text's line styles changed (docs/specs/rich-text.md, Key functionality 4 and 5): the keys
// of the editor and the inspector's Lines row toggle a style on the lines the caret or the
// selection covers, or on every line, and Enter continues a list. Pure functions of the text and
// the selection, so the editor, the inspector and their tests share them; the text stays the
// Markdown the contracts read (rich-text.ts), written back line by line. A checkbox is one of its
// kinds of line; a numbered line is a plain one that starts with its number, which only these edits
// know of (docs/specs/one-simple-app.md, item 23).
import {
  isBlockLine,
  isCheckLine,
  LINE_BULLET,
  LINE_DIVIDER,
  LINE_DONE,
  LINE_PLAIN,
  LINE_TITLE,
  LINE_TODO,
  markerOf,
  parseLines,
  writeLines,
  type RichLine,
} from '@applied/contracts/rich-text';

/** A style the keys and the Lines row toggle. */
export type LineStyle =
  'title' | 'bold' | 'italic' | 'underline' | 'strike' | 'mono' | 'bullet' | 'check' | 'number';

/** The styles, in the Lines row's order. */
export const LINE_STYLES: readonly LineStyle[] = [
  'title',
  'bold',
  'italic',
  'underline',
  'strike',
  'mono',
  'bullet',
  'check',
  'number',
];

// The number a line starts with, its dot and its space; three digits at most, so that no year is one
const NUMBER = /^(\d{1,3})\. /u;

// The number of a numbered line and how long it is written, undefined for any other line
function numberOf(line: RichLine | undefined): { value: number; length: number } | undefined {
  const match = line?.kind === LINE_PLAIN ? NUMBER.exec(line.text) : null;
  return match ? { value: Number(match[1]), length: match[0].length } : undefined;
}

// A line without the number it starts with
const unnumbered = (line: RichLine): RichLine => ({
  ...line,
  text: line.text.slice(numberOf(line)?.length ?? 0),
});

// The numbered lines around one of them numbered in their order, from the first one's number
function renumbered(lines: readonly RichLine[], index: number): RichLine[] {
  const next = [...lines];
  let first = index;

  if (!numberOf(lines[index])) {
    return next;
  }

  while (numberOf(lines[first - 1])) {
    first -= 1;
  }

  const from = numberOf(lines[first])?.value ?? 1;

  for (let i = first, line = next[i]; line && numberOf(line); i++, line = next[i]) {
    next[i] = { ...line, text: `${String(from + i - first)}. ${unnumbered(line).text}` };
  }

  return next;
}

/**
 * TextSelection
 *
 * Usage:  a text and its selection, as a textarea holds them: the start and end offsets, in UTF-16
 *         units (equal for a caret).
 */
export interface TextSelection {
  text: string;
  start: number;
  end: number;
}

/**
 * hasStyle
 *
 * Args:    line: a rich text's line; style: a style
 * Returns: whether the line has it (a divider has none)
 */
function hasStyle(line: RichLine, style: LineStyle): boolean {
  switch (style) {
    case 'title':
      return line.kind === LINE_TITLE;
    case 'bullet':
      return line.kind === LINE_BULLET;
    case 'check':
      return isCheckLine(line.kind);
    case 'number':
      return numberOf(line) !== undefined;
    case 'bold':
      return line.bold;
    case 'italic':
      return line.italic;
    case 'underline':
      return line.underline;
    case 'strike':
      return line.strike;
    case 'mono':
      return line.mono;
  }
}

// The line with the style set or taken away; a divider and a block's lines unchanged
function withStyle(line: RichLine, style: LineStyle, on: boolean): RichLine {
  if (line.kind === LINE_DIVIDER || isBlockLine(line.kind)) {
    return line;
  }

  switch (style) {
    case 'title':
      return {
        ...(on ? unnumbered(line) : line),
        kind: on ? LINE_TITLE : line.kind === LINE_TITLE ? LINE_PLAIN : line.kind,
      };
    case 'bullet':
      return {
        ...(on ? unnumbered(line) : line),
        kind: on ? LINE_BULLET : line.kind === LINE_BULLET ? LINE_PLAIN : line.kind,
      };
    case 'check':
      return on
        ? { ...unnumbered(line), kind: isCheckLine(line.kind) ? line.kind : LINE_TODO }
        : { ...line, kind: isCheckLine(line.kind) ? LINE_PLAIN : line.kind };
    case 'number':
      return on
        ? { ...line, kind: LINE_PLAIN, text: `1. ${unnumbered(line).text}` }
        : unnumbered(line);
    case 'bold':
    case 'italic':
    case 'underline':
    case 'strike':
    case 'mono':
      return { ...line, [style]: on };
  }
}

/**
 * stylesOf
 *
 * Args:    lines: some lines of a rich text
 * Returns: for each style, whether every line but the dividers has it (false when none is left)
 * Purpose: the state the Lines row shows
 */
export function stylesOf(lines: readonly RichLine[]): Record<LineStyle, boolean> {
  const styled = lines.filter((line) => line.kind !== LINE_DIVIDER);
  const all = (style: LineStyle): boolean =>
    styled.length > 0 && styled.every((line) => hasStyle(line, style));

  return {
    title: all('title'),
    bold: all('bold'),
    italic: all('italic'),
    underline: all('underline'),
    strike: all('strike'),
    mono: all('mono'),
    bullet: all('bullet'),
    check: all('check'),
    number: all('number'),
  };
}

/**
 * toggleAll
 *
 * Args:    text: a rich text; style: a style; on: set it (true) or take it away (false); when left
 *          out, set unless every line has it
 * Returns: the text with the style toggled on every line
 * Purpose: the Lines row on bricks selected, not being written
 */
export function toggleAll(text: string, style: LineStyle, on?: boolean): string {
  const lines = parseLines(text);
  const set = on ?? !stylesOf(lines)[style];

  const next = lines.map((line) => withStyle(line, style, set));
  return writeLines(style === 'number' && set ? numbered(next, 0, next.length - 1) : next);
}

// Lines just given a number, each run of them numbered in order, with the lines it joins
function numbered(lines: readonly RichLine[], first: number, last: number): RichLine[] {
  let next = [...lines];

  for (let i = first; i <= last; i++) {
    next = renumbered(next, i);
  }

  return next;
}

/**
 * tickedLine
 *
 * Args:    text: a rich text; index: which of its checkboxes, from 0
 * Returns: the text with that one ticked, or no more
 */
export function tickedLine(text: string, index: number): string {
  let left = index;

  return writeLines(
    parseLines(text).map((line) =>
      isCheckLine(line.kind) && left-- === 0
        ? { ...line, kind: line.kind === LINE_TODO ? LINE_DONE : LINE_TODO }
        : line,
    ),
  );
}

// Where each line starts in the text, and the line under an offset
function lineStarts(text: string): number[] {
  const starts = [0];

  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\n') {
      starts.push(i + 1);
    }
  }

  return starts;
}

function lineAt(starts: readonly number[], offset: number): number {
  let line = 0;

  while (line + 1 < starts.length && (starts[line + 1] ?? 0) <= offset) {
    line += 1;
  }

  return line;
}

// The wrappers on each side of a line's text, in UTF-16 units: two for each of the double markers
const wrappers = (line: RichLine): number =>
  [line.bold, line.underline, line.strike].filter(Boolean).length * 2 +
  [line.italic, line.mono].filter(Boolean).length;

// The markers before a line's text, in UTF-16 units, as writeLines writes them
function prefixOf(line: RichLine): number {
  if (line.kind === LINE_DIVIDER) {
    return 0;
  }

  const kind = isBlockLine(line.kind) ? 1 : markerOf(line.kind).length;

  return kind + (line.text === '' ? 0 : wrappers(line));
}

// An offset in a line moved to the same place of its text in the line rewritten
function moved(offset: number, before: RichLine, after: RichLine): number {
  // From what follows its number, which may come or go
  const had = numberOf(before)?.length ?? 0;
  const has = numberOf(after)?.length ?? 0;
  const inText = Math.min(Math.max(offset - prefixOf(before) - had, 0), before.text.length - had);
  return prefixOf(after) + Math.min(has + inText, after.text.length);
}

/**
 * coveredStyles
 *
 * Args:    selection: a text and its selection
 * Returns: the styles of the lines the selection covers (the caret's line for a caret)
 * Purpose: the Lines row's state while a text is being written
 */
export function coveredStyles(selection: TextSelection): Record<LineStyle, boolean> {
  const starts = lineStarts(selection.text);
  const lines = parseLines(selection.text);
  const first = lineAt(starts, selection.start);
  const last = lineAt(starts, selection.end);

  return stylesOf(lines.slice(first, last + 1));
}

/**
 * toggleCovered
 *
 * Args:    selection: a text and its selection; style: the style toggled
 * Returns: the text with the style set on the lines the selection covers (taken away when they all
 *          have it), the selection kept on the same characters of the lines' texts
 * Purpose: Ctrl+B, Ctrl+I, Ctrl+E, Ctrl+Alt+1, Ctrl+Shift+8, and the Lines row while writing
 */
export function toggleCovered(selection: TextSelection, style: LineStyle): TextSelection {
  const starts = lineStarts(selection.text);
  const lines = parseLines(selection.text);
  const first = lineAt(starts, selection.start);
  const last = lineAt(starts, selection.end);
  const on = !stylesOf(lines.slice(first, last + 1))[style];
  const styled = lines.map((line, i) =>
    i >= first && i <= last ? withStyle(line, style, on) : line,
  );
  const next = style === 'number' && on ? numbered(styled, first, last) : styled;
  const text = writeLines(next);
  const nextStarts = lineStarts(text);

  const place = (offset: number, line: number): number => {
    const before = lines[line];
    const after = next[line];
    /* v8 ignore next 3 */
    if (!before || !after) {
      return offset;
    }

    return (nextStarts[line] ?? 0) + moved(offset - (starts[line] ?? 0), before, after);
  };

  return {
    text,
    start: place(selection.start, first),
    end: place(selection.end, last),
  };
}

/**
 * enterInList
 *
 * Args:    selection: a rich text and its caret
 * Returns: the text after Enter when the caret is on a line of a list, a bullet, a checkbox or a
 *          number: a new one after it (the rest of the line carried into it, its box not ticked,
 *          the numbers after it in order), or, on an empty one, the list ended (the line made
 *          plain); undefined when Enter is not the list's (not a caret, not a list), so the
 *          field inserts its line break itself
 */
export function enterInList(selection: TextSelection): TextSelection | undefined {
  if (selection.start !== selection.end) {
    return undefined;
  }

  const starts = lineStarts(selection.text);
  const lines = parseLines(selection.text);
  const index = lineAt(starts, selection.start);
  const line = lines[index];

  const number = numberOf(line)?.length ?? 0;

  if (!line || (line.kind !== LINE_BULLET && !isCheckLine(line.kind) && number === 0)) {
    return undefined;
  }

  const lineStart = starts[index] ?? 0;

  if (line.text.slice(number).trim() === '') {
    const next = lines.map((each, i) =>
      i === index ? { ...unnumbered(each), kind: LINE_PLAIN } : each,
    );
    return { text: writeLines(next), start: lineStart, end: lineStart };
  }

  // The caret's place in the line's text: the part after it goes to the new bullet
  const offset = Math.min(
    Math.max(selection.start - lineStart - prefixOf(line), number),
    line.text.length,
  );
  const head: RichLine = { ...line, text: line.text.slice(0, offset) };
  const tail: RichLine = {
    ...line,
    kind: isCheckLine(line.kind) ? LINE_TODO : line.kind,
    text: line.text.slice(0, number) + line.text.slice(offset),
  };
  const next = renumbered(
    [...lines.slice(0, index), head, tail, ...lines.slice(index + 1)],
    index + 1,
  );
  const text = writeLines(next);
  const caret =
    (lineStarts(text)[index + 1] ?? 0) +
    prefixOf(next[index + 1] ?? tail) +
    (numberOf(next[index + 1])?.length ?? 0);

  return { text, start: caret, end: caret };
}

// What is typed at a line's start for a checkbox, and the marker it is written as
const TYPED_BOXES = [
  ['[] ', markerOf(LINE_TODO)],
  ['[ ] ', markerOf(LINE_TODO)],
  ['[x] ', markerOf(LINE_DONE)],
] as const;

/**
 * typedList
 *
 * Args:    selection: a text and its caret, just typed in; before: the text before that; rich: whether it
 *          is a rich text: a plain one keeps its numbers as typed
 * Returns: the text as the lists make it: "[] " just typed at a line's start a checkbox, the numbers
 *          around the caret in order once a line has come or gone; undefined when they leave it so
 */
export function typedList(
  selection: TextSelection,
  before: string,
  rich: boolean,
): TextSelection | undefined {
  const { text, start, end } = selection;

  if (start !== end || text === before) {
    return undefined;
  }

  const lineStart = text.lastIndexOf('\n', start - 1) + 1;

  if (text.length === before.length + 1) {
    const typed = text.slice(lineStart, start).replace(/^- (?=\[)/u, '');
    const box = TYPED_BOXES.find(([marker]) => marker === typed);

    if (box && box[1] !== text.slice(lineStart, start)) {
      const caret = lineStart + box[1].length;
      return {
        text: text.slice(0, lineStart) + box[1] + text.slice(start),
        start: caret,
        end: caret,
      };
    }
  }

  if (!rich || text.split('\n').length === before.split('\n').length) {
    return undefined;
  }

  const lines = parseLines(text);
  const index = lineAt(lineStarts(text), start);
  const at = numberOf(lines[index]) ? index : index + 1;
  const written = writeLines(renumbered(lines, at));

  if (written === text) {
    return undefined;
  }

  // Only numbers have changed: the caret keeps its place in its line
  const next = parseLines(written);
  const was = lines[index];
  const now = next[index];
  const caret =
    (lineStarts(written)[index] ?? 0) + (was && now ? moved(start - lineStart, was, now) : 0);
  return { text: written, start: caret, end: caret };
}

/**
 * isNumbered
 *
 * Args:    raw: a line as typed
 * Returns: whether it starts with a number of a list: typed, it makes its text rich as a marker does
 */
export const isNumbered = (raw: string): boolean => NUMBER.test(raw);

/**
 * markerSpans
 *
 * Args:    line: a line as typed
 * Returns: the parts of the line that are markers, [start, end) in UTF-16 units, in order: its kind
 *          marker and its wrappers' opening and closing (the whole line for a divider)
 * Purpose: the editor dims them (docs/specs/rich-text.md, Key functionality 4)
 */
export function markerSpans(raw: string): [number, number][] {
  const [line] = parseLines(raw);

  if (!line) {
    /* v8 ignore next */
    return [];
  }

  if (line.kind === LINE_DIVIDER) {
    return [[0, raw.length]];
  }

  const spans: [number, number][] = [];
  let at = 0;

  if (line.kind !== LINE_PLAIN) {
    at = isBlockLine(line.kind) ? 1 : markerOf(line.kind).length;
    spans.push([0, at]);
  }

  const wrap = wrappers(line);

  if (wrap > 0 && line.text !== '') {
    spans.push([at, at + wrap]);
    spans.push([at + wrap + line.text.length, at + 2 * wrap + line.text.length]);
  }

  return spans;
}

/**
 * linesOf
 *
 * Args:    fields: a brick's
 * Returns: its text's lines as styles read them: parsed when rich, each line plain otherwise
 */
export function linesOf(fields: { text: string; rich?: boolean | undefined }): RichLine[] {
  return fields.rich === true
    ? parseLines(fields.text)
    : fields.text.split('\n').map((text) => ({
        kind: LINE_PLAIN,
        bold: false,
        underline: false,
        strike: false,
        italic: false,
        mono: false,
        text,
      }));
}
