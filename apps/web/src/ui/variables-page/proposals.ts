// What is proposed while a formula is typed (docs/specs/formulas-for-people.md, items 2 to 6), apart from
// React so that it is tested alone: the names and functions that fit the word at the caret, in order; what
// taking one writes; and the function the caret is in, with the value being typed.
import type { Variable } from '../../api/variables.js';
import { commaSeparates } from '../../api/typed-numbers.js';
import { masked, pieceOf } from '../../board/formula-pieces.js';
import { nameOf } from '../../board/lines.js';

/**
 * Called
 *
 * Usage:  a function a formula may call, as the engine names it (crates/applied-formulas): the values it
 *         takes, whether the last one may come again, what it gives, and its names in Excel.
 */
interface Called {
  name: string;
  values: readonly string[];
  more?: boolean;
  note: string;
  aliases?: readonly string[];
}

const called = (
  name: string,
  values: string,
  note: string,
  aliases: readonly string[] = [],
): Called => ({
  name,
  values: values
    .replace('…', '')
    .split(';')
    .map((value) => value.trim())
    .filter(Boolean),
  ...(values.includes('…') ? { more: true } : {}),
  note,
  aliases,
});

/** The functions, the most used first. */
const CALLED: readonly Called[] = [
  called('sum', 'value; value; …', 'Adds them', ['somme']),
  called('average', 'value; value; …', 'Their mean', ['moyenne', 'mean', 'avg']),
  called('min', 'value; value; …', 'The smallest'),
  called('max', 'value; value; …', 'The largest'),
  called('if', 'test; then; else', 'One or the other', ['si']),
  called('round', 'value; digits', 'To the nearest', ['arrondi']),
  called('sqrt', 'value', 'Square root', ['racine']),
  called('abs', 'value', 'Without its sign'),
  called('count', 'value; value; …', 'How many', ['nb']),
  called('median', 'value; value; …', 'The middle one', ['mediane']),
  called('product', 'value; value; …', 'Multiplies them', ['produit']),
  called('floor', 'value; digits', 'Rounded down', ['ent', 'int', 'rounddown', 'arrondi.inf']),
  called('ceil', 'value; digits', 'Rounded up', ['roundup', 'arrondi.sup']),
  called('mod', 'value; divisor', 'What a division leaves'),
  called('sign', 'value', '-1, 0 or 1', ['signe']),
  called('iferror', 'value; otherwise', 'When it cannot be calculated', ['sierreur']),
  called('sin', 'angle', 'In radians, or 90°'),
  called('cos', 'angle', 'In radians, or 90°'),
  called('tan', 'angle', 'In radians, or 90°'),
  called('asin', 'value', 'The angle', ['arcsin']),
  called('acos', 'value', 'The angle', ['arccos']),
  called('atan', 'value', 'The angle', ['arctan']),
  called('ln', 'value', 'Natural logarithm'),
  called('log', 'value', 'To the base 10', ['log10']),
  called('exp', 'value', 'e to this power'),
  called('isprime', 'value', 'Whether it is prime'),
];

/**
 * Sign
 *
 * Usage:  a sign of a formula that is only written (docs/specs/formulas-for-people.md, item 33), which no key
 *         types: its name, what taking it writes and where the caret goes in that, at its end when left out,
 *         what it is, the formula its drawing in the list shows, and other words it is found by.
 */
export interface Sign {
  name: string;
  put: string;
  caret?: number;
  note: string;
  sample: string;
  aliases?: readonly string[];
}

const sign = (
  name: string,
  put: string,
  note: string,
  sample: string,
  aliases: readonly string[] = [],
): Sign => {
  // "|" says where the caret goes
  const caret = put.indexOf('|');
  return {
    name,
    put: put.replace('|', ''),
    ...(caret < 0 ? {} : { caret }),
    note,
    sample,
    aliases,
  };
};

/** The signs, in the order they are proposed. */
export const SIGNS: readonly Sign[] = [
  sign('vec', 'vec(', 'A vector', 'vec(u)', ['vecteur', 'arrow']),
  sign('hat', 'hat(', 'A hat over it', 'hat(x)', ['chapeau']),
  sign('dot', 'dot(', 'Its rate in time', 'dot(x)', ['point']),
  sign('grad', 'grad(', 'Gradient', 'grad(f)', ['nabla']),
  sign('div', 'div(', 'Divergence', 'div(vec(u))', ['nabla']),
  sign('curl', 'curl(', 'Curl', 'curl(vec(u))', ['rot', 'nabla']),
  sign('d/dx', 'd/dx ', 'Derivative', 'd/dx f', ['derivative', 'derivee']),
  sign('partial', 'partial ', 'Partial derivative', 'partial u/partial t', []),
  sign('int', 'int(|; x = 0..1)', 'Integral, with its bounds', 'int(f; x = a..b)', ['integral']),
  sign('sum of', 'sum(|; k = 1..n)', 'Sum, with its bounds', 'sum(u; k = 1..n)'),
  sign('product of', 'product(|; k = 1..n)', 'Product, with its bounds', 'product(u; k = 1..n)'),
  sign('lim', 'lim(|; x -> 0)', 'Limit', 'lim(f; x -> 0)', ['limit']),
  sign('about', '≈ ', 'About equal to', 'a ≈ b', ['approx', 'environ', 'almost']),
  sign('to', '→ ', 'Goes to', 'a → b', ['tends', 'arrow', 'vers']),
  sign('implies', '⇒ ', 'Implies', 'a ⇒ b', ['donc', 'so']),
  sign('plusminus', '± ', 'Plus or minus', 'a ± b', ['plus or minus', 'minus']),
  sign('infinity', '∞', 'Infinity', '∞', ['infini']),
  sign('in', '∈ ', 'Belongs to', 'x ∈ E', ['belongs', 'element', 'dans']),
  sign('"words"', '"|"', 'Words in the formula', '"words"', ['text', 'words', 'texte', 'mots']),
];

/** Their names. */
export const FUNCTIONS: readonly string[] = CALLED.map(({ name }) => name);

/**
 * Choice
 *
 * Usage:  a name a formula may read: what it is worth now, its note, and its page when it is another one.
 */
export interface Choice {
  name: string;
  worth?: string | undefined;
  note?: string | undefined;
  page?: string | undefined;
  /** What taking it writes, when not its name: the piece of a value told apart by what it shows. */
  put?: string;
  /** What the arrows bring: before all the others, in the order given. */
  lead?: boolean;
}

/** A row of the list: a name, a function, or a sign. */
export interface Row extends Choice {
  isFunction?: boolean;
  /** Of a sign: the formula its drawing shows, and where the caret goes in what it writes. */
  sample?: string;
  caret?: number;
}

/**
 * Proposal
 *
 * Usage:  the rows; the part of the text one of them replaces ([start, end]); and whether the first is
 *         ready to be taken by Tab, which is not so for a word that may be whole as it is.
 */
export interface Proposal {
  rows: Row[];
  start: number;
  end: number;
  ready: boolean;
}

// The rows drawn at most: past them, one more letter is typed rather than read
const MAX_ROWS = 50;
// From how many letters a word is looked for inside the names, and after a number (where it may be a unit)
const INSIDE_FROM = 2;
const AFTER_NUMBER_FROM = 3;

const nameStart = (c: string): boolean => /[\p{L}_]/u.test(c);
const nameRest = (c: string): boolean => /[\p{L}\p{N}_.]/u.test(c);

// Where a value is expected: at the start of a formula, after an operation, a bracket, a separator
const EXPECTS = /(?:[=+\-−*×·/÷^([;<>≤≥]|,\s|(?:^|[^\p{L}\p{N}_])(?:and|or|not))\s*$/u;

/**
 * expectsValue
 *
 * Args:    text: what is typed; caret: where the caret is
 * Returns: whether a value is to come there, in a formula: what a press or an arrow key points at
 */
export const expectsValue = (text: string, caret: number): boolean =>
  text.includes('=') && EXPECTS.test(masked(text).slice(0, caret));

// The names last taken, the latest first, kept from one opening to the next
const RECENT_KEY = 'applied.formula-names';
const RECENT = 40;
let recent: string[] | undefined;

const recents = (): string[] => {
  if (recent === undefined) {
    try {
      const kept: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
      recent = Array.isArray(kept) ? kept.filter((name) => typeof name === 'string') : [];
    } catch {
      recent = [];
    }
  }

  return recent;
};

/** A name or a function taken: the first of its group from now on. */
export function used(name: string): void {
  recent = [name, ...recents().filter((one) => one !== name)].slice(0, RECENT);

  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(recent));
  } catch {
    // Full or refused: known until the page closes
  }
}

// The names in small letters, made once for each list: a project may have 20 000
const lowered = new WeakMap<readonly Choice[], string[]>();

const lowerOf = (choices: readonly Choice[]): string[] => {
  let lower = lowered.get(choices);

  if (!lower) {
    lower = choices.map(({ name }) => name.toLowerCase());
    lowered.set(choices, lower);
  }

  return lower;
};

// How well a name fits a word: it starts so, one of its words does, or it holds it; undefined when not
function fit(name: string, word: string): number | undefined {
  const at = name.indexOf(word);

  if (at <= 0) {
    return at === 0 ? 0 : undefined;
  }

  for (let next = at; next > 0; next = name.indexOf(word, next + 1)) {
    if (!/[\p{L}\p{N}]/u.test(name[next - 1] ?? '')) {
      return 1;
    }
  }

  return word.length >= INSIDE_FROM ? 2 : undefined;
}

/**
 * proposals
 *
 * Args:    typed: what is; caret: where the caret is; choices: the names that may be read, this
 *          page's first
 * Returns: the rows for the word the caret ends: this page's names, the functions, the signs, the other pages'
 *          names, each group with those that start so, then those with a word that does, then those that
 *          hold it, the last used first; a name of several words from any of its spaces ("Copper pl").
 *          With no word, where a value is expected, this page's names alone
 */
export function proposals(typed: string, caret: number, choices: readonly Choice[]): Proposal {
  const text = masked(typed);
  let start = caret;

  while (start > 0 && nameRest(text[start - 1] ?? '')) {
    start -= 1;
  }

  const word = text.slice(start, caret);
  const before = text.slice(0, start);
  const none: Proposal = { rows: [], start, end: caret, ready: false };
  const ranks = new Map(recents().map((name, at) => [name, at]));
  const byUse = (a: Row, b: Row): number =>
    Number(b.lead === true) - Number(a.lead === true) ||
    (ranks.get(a.name) ?? RECENT) - (ranks.get(b.name) ?? RECENT);

  if (word === '') {
    const own = EXPECTS.test(before) ? choices.filter(({ page }) => page === undefined) : [];
    return { ...none, rows: own.sort(byUse).slice(0, MAX_ROWS), ready: true };
  }

  const lower = lowerOf(choices);

  // Back over the words before, as long as a name begins so
  let from = start;

  for (let back = start; back > 1 && text[back - 1] === ' ' && nameRest(text[back - 2] ?? '');) {
    back -= 1;

    while (back > 0 && nameRest(text[back - 1] ?? '')) {
      back -= 1;
    }

    const longer = text.slice(back, caret).toLowerCase();

    if (lower.some((name) => name.startsWith(longer))) {
      from = back;
    }
  }

  // A number alone is none; one that ends a name is ("Line 12")
  if (from === start && !nameStart(word[0] ?? '')) {
    return none;
  }

  const name = text.slice(from, caret);
  const wanted = name.toLowerCase();
  // The word after a number may be its unit: "0.5 s" is no function, and "10 min" no name yet
  const afterNumber = /(?:^|[^\p{L}\p{N}_.])[0-9][0-9.,]*\s*$/u.test(text.slice(0, from));

  if (afterNumber && name.length < AFTER_NUMBER_FROM) {
    return none;
  }

  const own: Row[][] = [[], [], []];
  const others: Row[][] = [[], [], []];
  let whole = false;

  for (const [at, choice] of choices.entries()) {
    const fits = fit(lower[at] ?? '', wanted);

    if (fits !== undefined) {
      whole ||= choice.name === name && choice.put === undefined;
      (choice.page === undefined ? own : others)[fits]?.push(choice);
    }
  }

  const functions: Row[][] = [[], [], []];

  for (const { name, note, aliases } of from < start || afterNumber ? [] : CALLED) {
    const alias = aliases?.find((one) => one.startsWith(wanted));
    const fits = fit(name, wanted) ?? (alias === undefined ? undefined : 0);

    if (fits !== undefined) {
      functions[fits]?.push({
        name,
        note: alias === undefined || name.startsWith(wanted) ? note : `${alias}: ${note}`,
        isFunction: true,
      });
    }
  }

  const signs: Row[][] = [[], [], []];

  // From two letters: one alone is most often a name of the formula
  for (const { aliases, ...one } of from < start || afterNumber || name.length < INSIDE_FROM
    ? []
    : SIGNS) {
    if ([one.name, ...(aliases ?? [])].some((called) => called.startsWith(wanted))) {
      signs[0]?.push(one);
    }
  }

  const rows = [...own, ...functions, ...signs, ...others].flatMap((group) => group.sort(byUse));

  // The name as it is typed first: nothing is to be taken, unless the word goes on
  if (whole) {
    rows.sort((a, b) => Number(b.name === name) - Number(a.name === name));
  }

  return whole && rows.length === 1
    ? { ...none, start: from }
    : { rows: rows.slice(0, MAX_ROWS), start: from, end: caret, ready: !whole && !afterNumber };
}

/**
 * applyProposal
 *
 * Args:    text: what is typed; place: the part replaced; row: the one taken
 * Returns: the text with it in place, and where the caret goes; a function comes with its bracket open,
 *          over the one already there
 */
export function applyProposal(
  text: string,
  place: Pick<Proposal, 'start' | 'end'>,
  row: Row,
): { text: string; caret: number } {
  const after = text.slice(place.end);
  const opened = row.isFunction === true && after.startsWith('(');
  const put = row.isFunction === true && !opened ? `${row.name}(` : (row.put ?? row.name);

  return {
    text: text.slice(0, place.start) + put + after,
    caret: place.start + (row.caret ?? put.length) + (opened ? 1 : 0),
  };
}

/** The function the caret is in, and the rank of the value being typed there. */
export interface Inside {
  of: Called;
  value: number;
}

/**
 * callAt
 *
 * Args:    typed: a formula; caret: where the caret is; commas: whether a comma between two
 *          digits separates values on this PC
 * Returns: the function whose brackets the caret is in; undefined for none, or brackets that only group
 */
export function callAt(typed: string, caret: number, commas = commaSeparates): Inside | undefined {
  const text = masked(typed);
  const open: { of: Called | undefined; value: number }[] = [];
  let word = '';
  let quoted = false;

  for (let at = 0; at < caret; at += 1) {
    const c = text[at] ?? '';

    if (c === "'") {
      quoted = !quoted;
    }

    if (quoted) {
      continue;
    }

    if (nameRest(c)) {
      word += c;
      continue;
    }

    const last = open.at(-1);

    if (c === '(') {
      const name = word.toLowerCase();
      open.push({
        of: CALLED.find((one) => one.name === name || one.aliases?.includes(name)),
        value: 0,
      });
    } else if (c === ')') {
      open.pop();
    } else if (
      last &&
      (c === ';' ||
        (c === ',' &&
          (commas || !(/\d/.test(text[at - 1] ?? '') && /\d/.test(text[at + 1] ?? '')))))
    ) {
      last.value += 1;
    }

    word = '';
  }

  const last = open.at(-1);
  return last?.of && { of: last.of, value: last.value };
}

/**
 * choicesOf
 *
 * Args:    names: those that may be read, with their lines (namesOn); home: the page typed on; pages: the
 *          project's
 * Returns: each as the list shows it; a value without a title is in none, it is pressed or pointed at
 */
export function choicesOf(
  names: ReadonlyMap<string, Variable>,
  home: number | undefined,
  pages: readonly { id: number; title: string }[],
): Choice[] {
  const titles = new Map(pages.map(({ id, title }) => [id, title]));

  return [...names].flatMap(([name, line]) =>
    line.title === ''
      ? []
      : [
          {
            name: line.title ?? name,
            ...(line.title === undefined ? {} : { put: pieceOf('line', line.id, nameOf(line)) }),
            worth: line.result?.text ?? line.input,
            note: line.note,
            page: line.home === home ? undefined : titles.get(line.home ?? -1),
          },
        ],
  );
}

/**
 * inSquare
 *
 * Args:    typed: what is typed; caret: where the caret is
 * Returns: whether the caret is inside a list's square brackets, not in a call in it: a press on a block there
 *          adds its name, one on a frame its values (docs/specs/plots-and-algebra.md, item 23)
 */
export function inSquare(typed: string, caret: number): boolean {
  const text = masked(typed).slice(0, caret);
  const open: string[] = [];

  for (const c of text) {
    if (c === '[' || c === '(') {
      open.push(c);
    } else if (c === ']' || c === ')') {
      open.pop();
    }
  }

  return open.at(-1) === '[';
}
