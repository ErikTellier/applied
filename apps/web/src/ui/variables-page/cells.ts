// What the variables page does with its cells, apart from React so that it is tested alone
// (docs/specs/variables-pages.md, items 3 to 5): the cursor moved between the cells as in a
// spreadsheet, a formula cut into names and the rest (the names drawn in blue), the names and
// functions proposed while a formula is typed, lines copied as text and pasted back, and the rows of
// a long page drawn, those in view only.

/** The columns of a section, in order. */
export const COLUMNS = ['name', 'value', 'result', 'note'] as const;

/** A column: a page with cases has one a case in place of the value and the result. */
export type Column = (typeof COLUMNS)[number] | `case:${number}`;

/** The columns a person types in: the result is calculated. */
export const editable = (column: Column): boolean => column !== 'result';

/** The columns of a page with cases, by their ids; COLUMNS without any. */
export const columnsOf = (cases: readonly number[]): readonly Column[] =>
  cases.length === 0
    ? COLUMNS
    : ['name', ...cases.map((id): Column => `case:${String(id) as `${number}`}`), 'note'];

/** The case of a column, undefined for one that is of none. */
export const caseOf = (column: Column): number | undefined =>
  column.startsWith('case:') ? Number(column.slice('case:'.length)) : undefined;

/**
 * Cursor
 *
 * Usage:  the cell the keyboard is on: a row of the page (every section's lines one after the
 * other) and a column.
 */
export interface Cursor {
  row: number;
  column: number;
}

/**
 * moveCursor
 *
 * Args:    cursor: where it is; key: the key pressed (ArrowUp, ArrowDown, ArrowLeft, ArrowRight,
 *          Tab, Home, End); back: Shift held with Tab; rows: how many rows the page has; columns:
 *          the page's
 * Returns: where it goes, within the page; undefined for a key that does not move it
 * Purpose: the arrows go between the cells, Tab to the next editable one and on to the next row
 */
export function moveCursor(
  cursor: Cursor,
  key: string,
  back: boolean,
  rows: number,
  columns: readonly Column[] = COLUMNS,
): Cursor | undefined {
  const last = columns.length - 1;
  const row = (value: number): number => Math.max(0, Math.min(rows - 1, value));

  switch (key) {
    case 'ArrowUp':
      return { row: row(cursor.row - 1), column: cursor.column };
    case 'ArrowDown':
      return { row: row(cursor.row + 1), column: cursor.column };
    case 'ArrowLeft':
      return { row: cursor.row, column: Math.max(0, cursor.column - 1) };
    case 'ArrowRight':
      return { row: cursor.row, column: Math.min(last, cursor.column + 1) };
    case 'Home':
      return { row: cursor.row, column: 0 };
    case 'End':
      return { row: cursor.row, column: last };
    case 'Tab': {
      // The next cell one types in, past the result
      let { row: at, column } = cursor;

      do {
        column += back ? -1 : 1;

        if (column > last) {
          column = 0;
          at += 1;
        } else if (column < 0) {
          column = last;
          at -= 1;
        }
      } while (!editable(columns[column] ?? 'result'));

      return at < 0 || at >= rows ? cursor : { row: at, column };
    }
    default:
      return undefined;
  }
}

/** The functions a formula may call, as the engine names them (crates/applied-formulas). */
export const FUNCTIONS: readonly string[] = [
  'sqrt',
  'abs',
  'min',
  'max',
  'round',
  'floor',
  'ceil',
  'mod',
  'if',
  'sin',
  'cos',
  'tan',
  'asin',
  'acos',
  'atan',
  'ln',
  'log',
  'exp',
  'isprime',
];

// The words of a formula that are not names
const WORDS = new Set(['for', 'in', 'and', 'or', 'not', 'true', 'false', 'per']);

/**
 * Token
 *
 * Usage:  a piece of a formula as it is drawn: a name (blue), or the rest as it is written.
 */
export interface Token {
  text: string;
  name: boolean;
}

// A name's first character, and the others (a dotted name, "Supply.Vs", is one)
const nameStart = (c: string): boolean => /[\p{L}_]/u.test(c);
const nameRest = (c: string): boolean => /[\p{L}\p{N}_.]/u.test(c);

/**
 * formulaTokens
 *
 * Args:    formula: a formula as shown, with names
 * Returns: its pieces, the names apart; a function, a word, and the unit after a number are not
 *          names
 */
export function formulaTokens(formula: string): Token[] {
  const tokens: Token[] = [];
  let plain = '';
  // Whether the last thing read was a number, whose word after is its unit
  let afterNumber = false;
  let at = 0;
  const flush = (): void => {
    if (plain) {
      tokens.push({ text: plain, name: false });
      plain = '';
    }
  };

  while (at < formula.length) {
    const c = formula[at] ?? '';

    // A quoted name: 'gap-small'
    if (c === "'") {
      const end = formula.indexOf("'", at + 1);

      if (end > at) {
        flush();
        tokens.push({ text: formula.slice(at, end + 1), name: true });
        at = end + 1;
        afterNumber = false;
        continue;
      }
    }

    if (nameStart(c)) {
      let end = at + 1;

      while (end < formula.length && nameRest(formula[end] ?? '')) {
        end += 1;
      }

      const word = formula.slice(at, end);
      const next = formula.slice(end).trimStart()[0];
      const isFunction = next === '(' && FUNCTIONS.includes(word.toLowerCase());
      const isName: boolean = !afterNumber && !isFunction && !WORDS.has(word);

      if (isName) {
        flush();
        tokens.push({ text: word, name: true });
      } else {
        plain += word;
      }

      // A unit may have several words: "N per m"
      afterNumber = afterNumber && !isName;
      at = end;
      continue;
    }

    if (/[0-9]/.test(c)) {
      afterNumber = true;
    } else if (!/\s/.test(c) && c !== '·') {
      afterNumber = false;
    }

    plain += c;
    at += 1;
  }

  flush();
  return tokens;
}

/**
 * Proposal
 *
 * Usage:  what is proposed while a formula is typed: the name or function, and the part of the
 * text it replaces ([start, end]).
 */
export interface Proposal {
  words: string[];
  start: number;
  end: number;
}

/**
 * proposals
 *
 * Args:    text: what is typed; caret: where the caret is; names: the lines' names that may be read
 * Returns: the names and functions that begin with the word the caret ends, the names first, at
 *          most 8; a name of several words from any of its spaces ("Copper pl" gives "Copper
 *          plates"); none when the caret ends no word, or the word is whole and alone
 */
export function proposals(text: string, caret: number, names: readonly string[]): Proposal {
  let start = caret;

  while (start > 0 && nameRest(text[start - 1] ?? '')) {
    start -= 1;
  }

  const word = text.slice(start, caret);
  const none = { words: [], start, end: caret };

  if (!word || !nameStart(word[0] ?? '')) {
    return none;
  }

  // Back over the words before, as long as a name begins so
  for (let back = start; back > 1 && text[back - 1] === ' ' && nameRest(text[back - 2] ?? '');) {
    back -= 1;

    while (back > 0 && nameRest(text[back - 1] ?? '')) {
      back -= 1;
    }

    const longer = text.slice(back, caret).toLowerCase();
    const several = names.filter((name) => name.toLowerCase().startsWith(longer));

    if (several.length > 0) {
      return several.length === 1 && several[0] === text.slice(back, caret)
        ? none
        : { words: several.slice(0, 8), start: back, end: caret };
    }
  }

  // The word after a number is its unit: "0.5 s" is no function
  if (/(^|[^\p{L}\p{N}_.])[0-9.,]+\s*$/u.test(text.slice(0, start))) {
    return none;
  }

  const lower = word.toLowerCase();
  const fitting = [
    ...new Set([
      ...names.filter((name) => name.toLowerCase().startsWith(lower)),
      ...FUNCTIONS.filter((name) => name.startsWith(lower)),
    ]),
  ];

  if (fitting.length === 1 && fitting[0] === word) {
    return none;
  }

  return { words: fitting.slice(0, 8), start, end: caret };
}

/**
 * applyProposal
 *
 * Args:    text: what is typed; proposal: where its word is; word: the one taken
 * Returns: the text with the word in place, and where the caret goes; a function taken opens its
 *          parenthesis
 */
export function applyProposal(
  text: string,
  proposal: Pick<Proposal, 'start' | 'end'>,
  word: string,
): { text: string; caret: number } {
  const put = FUNCTIONS.includes(word) ? `${word}(` : word;
  return {
    text: text.slice(0, proposal.start) + put + text.slice(proposal.end),
    caret: proposal.start + put.length,
  };
}

/**
 * CopiedLine
 *
 * Usage:  a line as it is copied: its name, its value or formula as typed, its result as shown and
 * its note.
 */
export interface CopiedLine {
  name: string;
  input: string;
  result: string;
  note: string;
}

/**
 * linesText
 *
 * Args:    lines: those copied
 * Returns: one line of text each, its cells apart with tabs ("R\t= (Vs - Vf) / If\t150 Ω\tThe
 *          resistor"): readable pasted elsewhere, and in a spreadsheet, columns
 */
export function linesText(lines: readonly CopiedLine[]): string {
  return lines
    .map((line) => [line.name, line.input, line.result, line.note].join('\t').trimEnd())
    .join('\n');
}

/**
 * Pasted
 *
 * Usage:  a line read from a text pasted: its name and value or formula, and its note; or the
 * whole line as the field at the end of a section takes it ("C = 10 nF", a test).
 */
export type Pasted = { name: string; input: string; note: string } | { text: string };

/**
 * readPasted
 *
 * Args:    text: what was pasted
 * Returns: a line for each line of text that holds one: copied from a page (cells apart with
 *          tabs), or typed as the field at the end of a section takes it
 */
export function readPasted(text: string): Pasted[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '')
    .map((line): Pasted => {
      const cells = line.split('\t');

      if (cells.length >= 2 && (cells[0] ?? '').trim() !== '') {
        return {
          name: (cells[0] ?? '').trim(),
          input: (cells[1] ?? '').trim(),
          note: (cells[3] ?? '').trim(),
        };
      }

      return { text: line };
    });
}

/**
 * Span
 *
 * Usage:  a piece of a section's rows as the document holds it: a row drawn (its index in the
 * section), or the height of the rows left out between two drawn ones.
 */
export type Span = { row: number } | { gap: number };

/**
 * rowsInView
 *
 * Args:    heights: each row's height in the section, measured or guessed; top, bottom: the part
 *          of the page in view, from the section's first row; keep: rows drawn wherever they are
 *          (the cursor's, the one being changed, the one dragged)
 * Returns: the rows drawn, in order, with the height of those left out between them
 * Purpose: a long page holds only the lines in view (docs/specs/variables-pages.md, "Long pages"),
 *          so that a page of 1 000 lines opens as fast as one of 20; the rows kept anyway let the
 *          cursor, a field being typed in and a drag outlive a scroll
 */
export function rowsInView(
  heights: readonly number[],
  top: number,
  bottom: number,
  keep: ReadonlySet<number>,
): Span[] {
  const spans: Span[] = [];
  let at = 0;
  let gap = 0;

  for (const [row, height] of heights.entries()) {
    if ((at + height > top && at < bottom) || keep.has(row)) {
      if (gap > 0) {
        spans.push({ gap });
        gap = 0;
      }

      spans.push({ row });
    } else {
      gap += height;
    }

    at += height;
  }

  if (gap > 0) {
    spans.push({ gap });
  }

  return spans;
}

// The place a refusal names for the API and the agents: "variables[0]: input: ", "sections[2]: "
const REFUSAL_PLACE = /^(?:[a-z]+\[\d+\]:\s*)?(?:[a-z]+:\s+)?/u;

/**
 * refusalWords
 *
 * Args:    message: a refusal as the server says it: "variables[0]: input: a colour stays a colour"
 * Returns: the words a person reads: "A colour stays a colour"
 * Purpose: the server names the entry and the field it refuses, which an agent needs to correct
 *          it; on the page the change refused is the one just typed, and the path reads as a fault
 *          of the app.
 */
export function refusalWords(message: string): string {
  const words = message.replace(REFUSAL_PLACE, '').trim() || message.trim();

  // A sentence starts with a capital; a unit or a name first ("km/h2 is not a unit") stays as is
  return /^(?:a|an|the|[a-z]{3,})\s/u.test(words) && !/^\S+ is not a unit/u.test(words)
    ? words.charAt(0).toUpperCase() + words.slice(1)
    : words;
}
