// What is proposed while a formula is typed (docs/specs/formulas-for-people.md, items 2 to 6), apart from
// React so that it is tested alone: the names and functions that fit the word at the caret, in order; what
// taking one writes; and the function the caret is in, with the value being typed.
import type { Variable } from '../../api/variables.js';
import { commaSeparates } from '../../api/typed-numbers.js';
import { masked, pieceOf } from '../../board/formula-pieces.js';
import { nameOf } from '../../board/lines.js';
import { EXPECTS } from './expects.js';
import { NAMED, type Shape } from './shapes.js';
import { isPrime } from './quotes.js';

/**
 * Called
 *
 * Usage:  a function a formula may call, as the engine names it (crates/applied-formulas): the values it
 *         takes, whether the last one may come again, what it gives, its names in Excel, and the other words it
 *         is found by, in English and French (docs/specs/plots-and-algebra.md, item 36).
 */
interface Called {
  name: string;
  values: readonly string[];
  more?: boolean;
  note: string;
  aliases: readonly string[];
  words: readonly string[];
}

const called = (
  name: string,
  values: string,
  note: string,
  aliases: readonly string[] = [],
  words = '',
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
  words: words === '' ? [] : words.split(', '),
});

/** The functions, the most used first. */
const CALLED: readonly Called[] = [
  called('sum', 'value; value; …', 'Adds them', ['somme'], 'total, add'),
  called(
    'average',
    'value; value; …',
    'Their mean',
    ['moyenne', 'mean', 'avg'],
    'expected value, espérance',
  ),
  called('min', 'value; value; …', 'The smallest', [], 'smallest, le plus petit'),
  called('max', 'value; value; …', 'The largest', [], 'largest, le plus grand'),
  called('if', 'test; then; else', 'One or the other', ['si'], 'condition'),
  called('round', 'value; digits', 'To the nearest', ['arrondi']),
  called('sqrt', 'value', 'Square root', ['racine'], 'square root, root, racine carrée'),
  called(
    'abs',
    'value',
    'Without its sign; how far from 0 for a complex number',
    ['module'],
    'absolute value, modulus, valeur absolue',
  ),
  called('count', 'value; value; …', 'How many', ['nb'], 'how many, number of, combien, nombre de'),
  called(
    'plot',
    'formula; x = from..to',
    'Draws its curve; roots, extrema or intersections marks them',
    ['courbe', 'tracer'],
    'curve, graph, chart, draw, graphique',
  ),
  called(
    'plot3d',
    'formula; x = from..to; y = from..to',
    'Draws the surface of a formula of two letters, turned by hand',
    ['surface'],
    '3d, three dimensions, relief, trois dimensions, surface',
  ),
  called(
    'polar',
    'distance; θ = from..to',
    'How far from the centre, by the angle θ',
    ['polaire'],
    'polar curve, rose, spiral, spirale, courbe polaire',
  ),
  called(
    'histogram',
    'values; bins',
    'How many values are in each range',
    ['histogramme'],
    'distribution, frequencies, répartition',
  ),
  called(
    'scatter',
    'xs; ys; fit = linear',
    'A cloud and the curve fitted to it',
    ['nuage'],
    'points, regression, trend, tendance, nuage de points, régression',
  ),
  called('points', 'xs; ys', 'Two lists as dots', [], 'cloud, dots, nuage de points'),
  called('line', 'xs; ys', 'Two lists as a broken line', [], 'ligne, chart, graphique'),
  called(
    'bars',
    '[label; label]; values',
    'A bar a value',
    ['barres'],
    'bar chart, column, diagramme en barres, bâtons',
  ),
  called(
    'pie',
    '[label; label]; values',
    'The shares of a whole',
    ['camembert'],
    'pie chart, shares, secteurs, parts',
  ),
  called(
    'boxplot',
    'values; values; …',
    'The median, the middle half and the extremes',
    [],
    'box plot, quartiles, boîte à moustaches',
  ),
  called(
    'linfit',
    'xs; ys',
    'The line fitted to two lists, a function',
    [],
    'linear regression, trend line, régression linéaire, droite',
  ),
  called('polyfit', 'xs; ys; degree', 'The polynomial fitted', [], 'polynomial regression'),
  called('expfit', 'xs; ys', 'The exponential fitted', [], 'exponential regression'),
  called('logfit', 'xs; ys', 'The logarithm fitted', [], 'logarithmic regression'),
  called('powerfit', 'xs; ys', 'The power law fitted', [], 'power regression, puissance'),
  called(
    'r2',
    'fit',
    'How well a fit follows its values',
    [],
    'R², goodness of fit, coefficient, détermination',
  ),
  called('corr', 'xs; ys', 'How two lists go together', [], 'correlation, pearson, corrélation'),
  called('cov', 'xs; ys', 'Their covariance', [], 'covariance'),
  called('spearman', 'xs; ys', 'How their ranks go together', [], 'rank correlation, rang'),
  called(
    'normal',
    'mean; stdev',
    'The normal law, a bell',
    [],
    'gaussian, bell, loi normale, gauss',
  ),
  called(
    'binomial',
    'tries; probability',
    'The successes of some tries',
    [],
    'loi binomiale, chance',
  ),
  called('poisson', 'mean', 'How many events there are', [], 'loi de poisson, chance'),
  called('uniform', 'from; to', 'All as likely', [], 'loi uniforme, random, chance'),
  called('exponential', 'rate', 'The wait until an event', [], 'loi exponentielle, chance'),
  called('student', 'degrees of freedom', "Student's law", [], 't distribution, loi de student'),
  called('chi2', 'degrees of freedom', 'The chi-squared law', [], 'khi deux, khi carré'),
  called('pdf', 'law; value', 'How likely a value is', [], 'density, densité, probability'),
  called(
    'cdf',
    'law; value',
    'How likely one is not over it',
    [],
    'cumulative, répartition, p-value',
  ),
  called(
    'inverse',
    'law; share',
    'The value a share of them is under',
    [],
    'quantile, critical value, valeur critique',
  ),
  called(
    'sample',
    'law; how many',
    'Values drawn by chance',
    [],
    'random, draw, tirage, hasard, aléatoire',
  ),
  called(
    'ttest',
    'values; values or a mean',
    'Whether two means differ, or a mean from a value',
    [],
    't-test, welch, student, hypothesis test, compare means, test de student, test d’hypothèse, comparer deux moyennes',
  ),
  called(
    'ztest',
    'values; mean; known stdev',
    'Whether a mean differs from a value, the spread being known',
    [],
    'z-test, hypothesis test, test d’hypothèse',
  ),
  called(
    'chi2test',
    'observed counts; expected counts',
    'Whether counts differ from those expected',
    [],
    'goodness of fit, hypothesis test, test du khi deux, test du khi carré, effectifs',
  ),
  called(
    'pvalue',
    'test',
    'How likely a gap as large is by chance alone',
    [],
    'p-value, significance, valeur p, signification',
  ),
  called('statistic', 'test', 'The t, the z or the χ² of a test', [], 'statistique'),
  called('median', 'value; value; …', 'The middle one', ['mediane'], 'médiane, middle'),
  called(
    'stdev',
    'value; value; …',
    'Standard deviation',
    ['stddev'],
    'standard deviation, spread, écart type',
  ),
  called('var', 'value; value; …', 'Variance, the square of stdev', ['variance']),
  called(
    'quantile',
    'values; share',
    'What a share of them is under',
    [],
    'percentile, quartile, centile, décile',
  ),
  called('weighted mean', 'values; weights', 'Mean by weight', ['wmean'], 'moyenne pondérée'),
  called('mode', 'value; value; …', 'The most frequent', [], 'most frequent, le plus fréquent'),
  called('range', 'value; value; …', 'From the smallest to the largest', [], 'spread, étendue'),
  called(
    'iqr',
    'value; value; …',
    'Spread of the middle half',
    [],
    'interquartile range, écart interquartile',
  ),
  called(
    'pstdev',
    'value; value; …',
    'Of a whole population',
    [],
    'standard deviation, écart type',
  ),
  called('pvar', 'value; value; …', 'Of a whole population', [], 'variance'),
  called('values', 'value; value; …', 'One list of all of them', [], 'valeurs'),
  called(
    'sort',
    'values',
    'From the smallest to the largest',
    ['trier'],
    'order, ascending, tri, ordonner, croissant',
  ),
  called('reverse', 'values', 'The last one first', [], 'descending, renverser, à l’envers'),
  called(
    'unique',
    'values',
    'Each value once',
    [],
    'distinct, without duplicates, sans doublons, distinctes',
  ),
  called(
    'filter',
    'values; t -> t < 12',
    'Those for which a test is true',
    ['filtrer', 'filtre'],
    'choose, keep, where, garder, choisir',
  ),
  called(
    'map',
    'values; t -> t^2',
    'A function of each value',
    [],
    'apply, transform, for each, appliquer, pour chaque',
  ),
  called(
    'cumsum',
    'values',
    'Each added to those before it',
    [],
    'cumulative sum, running total, somme cumulée, cumul',
  ),
  called(
    'diff',
    'values',
    'How far each is from the one before',
    [],
    'differences, steps, différences, écarts',
  ),
  called('zip', 'xs; ys', 'Two lists as pairs', [], 'pairs, couples, paires, assembler'),
  called('product', 'value; value; …', 'Multiplies them', ['produit']),
  called('floor', 'value; digits', 'Rounded down', ['ent', 'int', 'rounddown', 'arrondi.inf']),
  called('ceil', 'value; digits', 'Rounded up', ['roundup', 'arrondi.sup']),
  called('mod', 'value; divisor', 'What a division leaves', [], 'remainder, reste'),
  called('sign', 'value', '-1, 0 or 1', ['signe']),
  called('iferror', 'value; otherwise', 'When it cannot be calculated', ['sierreur']),
  called('sin', 'angle', 'In radians, or 90°'),
  called('cos', 'angle', 'In radians, or 90°'),
  called('tan', 'angle', 'In radians, or 90°'),
  called('asin', 'value', 'The angle', ['arcsin']),
  called('acos', 'value', 'The angle', ['arccos']),
  called('atan', 'value', 'The angle', ['arctan']),
  called('ln', 'value', 'Natural logarithm', [], 'natural logarithm, logarithme népérien'),
  called('log', 'value', 'To the base 10', ['log10'], 'logarithme'),
  called('exp', 'value', 'e to this power'),
  called('isprime', 'value', 'Whether it is prime', [], 'prime number, nombre premier'),
  called(
    'solve',
    'equation; letter',
    'What the letter is worth; a system: [f; g]; [x; y]',
    ['resoudre'],
    'equation, roots, zeros, inequality, système, équation, racines, résoudre',
  ),
  called('nsolve', 'equation; letter', 'Its solutions as decimals', [], 'numeric, équation'),
  called(
    'derive',
    'formula; letter; times',
    'Its derivative',
    ['deriver', 'derivee', 'diff'],
    'differentiate, dériver',
  ),
  called(
    'integrate',
    'formula; x = from..to',
    'Its integral, between two ends or without',
    ['integrale', 'integrer'],
    'intégrer',
  ),
  called('limit', 'formula; x -> 0', 'Where it goes', ['limite', 'lim'], 'limite, tends to'),
  called(
    'series',
    'formula; x = 0; order',
    'As powers of a letter',
    [],
    'taylor, expansion, développement limité, série',
  ),
  called('simplify', 'formula; x > 0', 'The same, shorter', ['simplifier'], 'reduce, réduire'),
  called(
    'expand',
    'formula',
    'The same without brackets',
    ['developper'],
    'multiply out, développer',
  ),
  called('factor', 'formula', 'The same as a product', ['factoriser'], 'factorise, factorize'),
  called('collect', 'formula; letter', 'By powers of a letter', [], 'group, regrouper'),
  called('together', 'formula', 'One fraction', [], 'common denominator, même dénominateur'),
  called(
    'apart',
    'formula; letter',
    'Simple fractions added',
    [],
    'partial fractions, éléments simples',
  ),
  called('numerator', 'formula', 'What is over its line', [], 'numérateur'),
  called('denominator', 'formula', 'What is under its line', [], 'dénominateur'),
  called('substitute', 'formula; x = value', 'A letter replaced', [], 'replace, remplacer'),
  called('re', 'value', 'Real part of a complex number', [], 'real part, partie réelle, complexe'),
  called(
    'im',
    'value',
    'Imaginary part of a complex number',
    [],
    'imaginary part, partie imaginaire, complexe',
  ),
  called(
    'arg',
    'value',
    'Angle of a complex number, from -π to π',
    ['argument'],
    'phase, angle, complexe',
  ),
  called(
    'conj',
    'value',
    'A complex number with its imaginary part turned over',
    ['conjugate', 'conjugué'],
    'complexe',
  ),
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

/** The signs that are no shape of the palette, in the order they are proposed. */
export const SIGNS: readonly Sign[] = [
  sign('hat', 'hat(', 'A hat over it', 'hat(x)', ['chapeau']),
  sign('about', '≈ ', 'About equal to', 'a ≈ b', ['approx', 'environ', 'almost']),
  sign('to', '→ ', 'Goes to', 'a → b', ['tends', 'arrow', 'vers']),
  sign('implies', '⇒ ', 'Implies', 'a ⇒ b', ['donc', 'so']),
  sign('plusminus', '± ', 'Plus or minus', 'a ± b', ['plus or minus', 'minus']),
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
  /** Of a shape: it is put in place of the word it was found by, its first box ready. */
  shape?: Shape;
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
// The most words a function or a shape is found by at once: "inférieur ou égal"
const MOST_WORDS = 4;

const nameStart = (c: string): boolean => /[\p{L}_]/u.test(c);
const nameRest = (c: string): boolean => /[\p{L}\p{N}_.]/u.test(c);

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

// In small letters, without accents: "derivee" finds "dérivée"
const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// What a function, a shape or a sign is found by: its name, then its other words, each with how it is shown
interface Findable {
  row: Row;
  by: readonly { shown: string; plain: string; name: boolean }[];
}

const findable = (row: Row, names: readonly string[], words: readonly string[] = []): Findable => ({
  row,
  by: [row.name, ...names, ...words].map((shown, at) => ({
    shown,
    plain: plain(shown),
    name: at <= names.length,
  })),
});

const FUNCTION_ROWS: readonly Findable[] = CALLED.map(({ name, note, aliases, words }) =>
  findable({ name, note, isFunction: true }, aliases, words),
);
const SHAPE_ROWS: readonly Findable[] = [
  ...NAMED.map((shape) =>
    findable(
      {
        name: shape.name,
        note: shape.note,
        shape,
        ...(shape.sample === undefined ? {} : { sample: shape.sample }),
      },
      shape.words ?? [],
    ),
  ),
  ...SIGNS.map(({ aliases, ...row }) => findable(row, aliases ?? [])),
];

// The group of the rows found by words that go on from the one typed whole, shown after the shapes
const GOES_ON = 3;

// Puts in `groups` the rows a word finds, by how well: a name that starts so, a word that does, one inside. The word
// that found it is said before what it is, when its name does not show why. One letter finds names alone. A word typed
// whole is found before those that go on from it: "somme" is a sum before it is a "somme cumulée"
function find(from: readonly Findable[], wanted: string, inside: boolean, groups: Row[][]): void {
  const whole = from.some(({ by }) => by.some((one) => one.plain === wanted));

  for (const { row, by } of from) {
    const inName = fit(by[0]?.plain ?? '', wanted);
    const long = wanted.length >= INSIDE_FROM;
    const word = by.find((one, at) => at > 0 && (long || one.name) && one.plain.startsWith(wanted));
    const within = long ? by.find((one, at) => at > 0 && fit(one.plain, wanted) === 1) : undefined;

    if (inName === 0 || (inName !== undefined && inside && !word && !within)) {
      groups[inName]?.push(row);
    } else if (word ?? within) {
      const said = (word ?? within)?.shown ?? '';
      const same = plain(row.note ?? '').startsWith(plain(said));
      const goesOn = whole && word?.plain.startsWith(`${wanted} `) === true;
      groups[goesOn ? GOES_ON : word ? 0 : 1]?.push(
        same ? row : { ...row, note: `${said}: ${row.note ?? ''}` },
      );
    }
  }
}

// Where the last words typed start, when together they begin what a function or a shape is found by ("standard dev");
// undefined for one word
function phraseStart(text: string, start: number, caret: number): number | undefined {
  let found: number | undefined;
  let back = start;

  for (let words = 1; words < MOST_WORDS && text[back - 1] === ' '; words += 1) {
    back -= 1;

    while (back > 0 && nameRest(text[back - 1] ?? '')) {
      back -= 1;
    }

    const phrase = plain(text.slice(back, caret));

    if (
      [...FUNCTION_ROWS, ...SHAPE_ROWS].some(({ by }) =>
        by.some((one) => one.plain.startsWith(phrase)),
      )
    ) {
      found = back;
    }
  }

  return found;
}

// The letters a formula gives a range or a limit: k in "sum(k^2; k = 1..n)", x in "lim(f; x -> 0)", after a bracket
const RANGED = /[;,]\s*([\p{L}_][\p{L}\p{N}_]*)\s*(?:=|->|→)/gu;

/**
 * proposals
 *
 * Args:    typed: what is; caret: where the caret is; choices: the names that may be read, this
 *          page's first
 * Returns: the rows for the word the caret ends: this page's names, the functions, the shapes, the other pages'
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

  // A letter of the formula's own is whole as it is
  if (from === start && [...text.matchAll(RANGED)].some(([, letter]) => letter === word)) {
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

  const functions: Row[][] = [[], [], [], []];
  const shapes: Row[][] = [[], [], [], []];

  if (from === start && !afterNumber) {
    const several = phraseStart(text, start, caret);

    // Several words that begin one are no name of their own
    if (several !== undefined) {
      const phrase = plain(text.slice(several, caret));
      find(FUNCTION_ROWS, phrase, false, functions);
      find(SHAPE_ROWS, phrase, false, shapes);
      const rows = [...functions, ...shapes].flatMap((group) => group.sort(byUse));
      return { rows: rows.slice(0, MAX_ROWS), start: several, end: caret, ready: true };
    }

    const word = plain(name);
    find(FUNCTION_ROWS, word, true, functions);

    // From two letters: one alone is most often a name of the formula
    if (name.length >= INSIDE_FROM) {
      find(SHAPE_ROWS, word, false, shapes);
    }
  }

  const longer = [...functions.splice(GOES_ON), ...shapes.splice(GOES_ON)];
  const rows = [...own, ...functions, ...shapes, ...longer, ...others].flatMap((group) =>
    group.sort(byUse),
  );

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

// Whether the bracket opened before `from` holds a letter's range: "int(f; x = 0..1)"
function hasRange(text: string, from: number): boolean {
  let depth = 0;
  let inside = '';

  for (const c of text.slice(from)) {
    if (c === '(' || c === '[') {
      depth += 1;
    } else if (c === ')' || c === ']') {
      if (depth === 0) {
        break;
      }

      depth -= 1;
    } else if (depth === 0) {
      inside += c;
    }
  }

  return [...inside.matchAll(RANGED)].length > 0;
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

    if (quoted) {
      if (c === "'") {
        if (text[at + 1] === "'") {
          at += 1;
        } else {
          quoted = false;
        }
      }

      continue;
    }

    if (c === "'") {
      if (isPrime(text, at)) {
        word += c;
      } else {
        quoted = true;
      }

      continue;
    }

    if (nameRest(c)) {
      word += c;
      continue;
    }

    const last = open.at(-1);

    if (c === '(') {
      const name = plain(word);
      const before = plain(text.slice(0, at));
      open.push({
        // One of two words first: "weighted mean" is no "mean". With a range, it is the large sign, not the function
        of: hasRange(text, at + 1)
          ? undefined
          : (CALLED.find((one) => one.name.includes(' ') && before.endsWith(one.name)) ??
            CALLED.find((one) => one.name === name || one.aliases.includes(name))),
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
