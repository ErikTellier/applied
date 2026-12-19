// A rich text's line styles changed (docs/specs/rich-text.md, Key functionality 4 and 5): the keys
// of the editor and the inspector's Lines row toggle a style on the lines the caret or the
// selection covers, or on every line, and Enter continues a list. Pure functions of the text and
// the selection, so the editor, the inspector and their tests share them; the text stays the
// Markdown the contracts read (rich-text.ts), written back line by line.
import {
  LINE_BULLET,
  LINE_DIVIDER,
  LINE_NAME,
  LINE_PLAIN,
  LINE_TITLE,
  parseLines,
  writeLines,
  type RichLine,
} from '@applied/contracts/rich-text';

/** A style the keys and the Lines row toggle. */
export type LineStyle = 'title' | 'bold' | 'italic' | 'underline' | 'strike' | 'mono' | 'bullet';

/** The styles, in the Lines row's order. */
export const LINE_STYLES: readonly LineStyle[] = [
  'title',
  'bold',
  'italic',
  'underline',
  'strike',
  'mono',
  'bullet',
];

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
export function hasStyle(line: RichLine, style: LineStyle): boolean {
  switch (style) {
    case 'title':
      return line.kind === LINE_TITLE;
    case 'bullet':
      return line.kind === LINE_BULLET;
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
  if (line.kind === LINE_DIVIDER || line.kind >= LINE_NAME) {
    return line;
  }

  switch (style) {
    case 'title':
      return {
        ...line,
        kind: on ? LINE_TITLE : line.kind === LINE_TITLE ? LINE_PLAIN : line.kind,
      };
    case 'bullet':
      return {
        ...line,
        kind: on ? LINE_BULLET : line.kind === LINE_BULLET ? LINE_PLAIN : line.kind,
      };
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

  return writeLines(lines.map((line) => withStyle(line, style, set)));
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

  const kind = line.kind === LINE_PLAIN ? 0 : line.kind >= LINE_NAME ? 1 : 2;

  return kind + (line.text === '' ? 0 : wrappers(line));
}

// An offset in a line moved to the same place of its text in the line rewritten
function moved(offset: number, before: RichLine, after: RichLine): number {
  const inText = Math.min(Math.max(offset - prefixOf(before), 0), before.text.length);
  return prefixOf(after) + Math.min(inText, after.text.length);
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
  const next = lines.map((line, i) =>
    i >= first && i <= last ? withStyle(line, style, on) : line,
  );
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
 * Returns: the text after Enter when the caret is on a bullet: a new bullet after it (the rest of
 *          the line carried into it), or, on an empty bullet, the bullet ended (the line made
 *          plain); undefined when Enter is not the list's (not a caret, not a bullet), so the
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

  if (line?.kind !== LINE_BULLET) {
    return undefined;
  }

  const lineStart = starts[index] ?? 0;

  if (line.text.trim() === '') {
    const next = lines.map((each, i) => (i === index ? { ...each, kind: LINE_PLAIN } : each));
    return { text: writeLines(next), start: lineStart, end: lineStart };
  }

  // The caret's place in the line's text: the part after it goes to the new bullet
  const offset = Math.min(
    Math.max(selection.start - lineStart - prefixOf(line), 0),
    line.text.length,
  );
  const head: RichLine = { ...line, text: line.text.slice(0, offset) };
  const tail: RichLine = { ...line, text: line.text.slice(offset) };
  const next = [...lines.slice(0, index), head, tail, ...lines.slice(index + 1)];
  const text = writeLines(next);
  const caret = (lineStarts(text)[index + 1] ?? 0) + prefixOf(tail);

  return { text, start: caret, end: caret };
}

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
    at = line.kind >= LINE_NAME ? 1 : 2;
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
