// The shapes a formula is made of, as the palette over its field shows them and as they are found by their name
// (docs/specs/plots-and-algebra.md, items 35 and 36): by tab, what one writes and which boxes are filled in turn. Only what the engine calculates or sets as on
// paper is here: a unit test checks each function against the engine's own list. Kept apart from React, so that it is
// tested alone.
import { masked } from '../../board/formula-pieces.js';
import type { Written } from './drawn-caret.js';
import { expectsValue } from './expects.js';

/**
 * Shape
 *
 * Usage:  one tile of the palette. note: what it is, in words; put: what a press writes, "|" at each box to fill, in
 *         turn; alone: the same where no value is before it, for a shape that goes on one ("^2"); sample: the formula
 *         its tile draws; word: what its tile says instead, when it has no drawing of its own; name, words: what it is
 *         found by, typed in the field, in English and French. A function has none: it is found by those of its own.
 */
export interface Shape {
  note: string;
  put: string;
  alone?: string;
  sample?: string;
  word?: string;
  name?: string;
  words?: readonly string[];
}

const drawn = (note: string, put: string, sample = put.replaceAll('|', '')): Shape => ({
  note,
  put,
  sample,
});
const after = (note: string, put: string, sample: string): Shape => ({
  note,
  put,
  alone: `(|)${put}`,
  sample,
});
const word = (name: string, note: string, values = '|'): Shape => ({
  note,
  put: `${name}(${values})`,
  word: name,
});
const found = (shape: Shape, name: string, words: string): Shape => ({
  ...shape,
  name,
  words: words.split(', '),
});
const letter = (note: string, sign: string): Shape => ({ note, put: sign, word: sign });

const GREEK =
  'α alpha,β beta,γ gamma,δ delta,ε epsilon,ζ zeta,η eta,θ theta,κ kappa,λ lambda,μ mu,ν nu,ξ xi,π pi,ρ rho,σ sigma,' +
  'τ tau,φ phi,χ chi,ψ psi,ω omega,Γ Gamma,Δ Delta,Θ Theta,Λ Lambda,Φ Phi,Ψ Psi,Ω Omega';

/** The tabs of the palette, in order. The matrices come with the step that builds them. */
export const TABS: readonly { name: string; shapes: readonly Shape[] }[] = [
  {
    name: 'Basics',
    shapes: [
      found(
        drawn('Fraction', '(|)/(|)'),
        'fraction',
        'over, divided by, quotient, ratio, sur, divisé par, rapport',
      ),
      found(after('Power', '^(|)', 'x^()'), 'power', 'exponent, puissance, exposant'),
      found(after('Squared', '^2', 'x^2'), 'squared', 'au carré, carré'),
      drawn('Square root', 'sqrt(|)'),
      found(drawn('Brackets', '(|)'), 'brackets', 'parentheses, parenthèses'),
      drawn('Without its sign', 'abs(|)'),
      found(drawn('e to a power', 'e^(|)'), 'exponential', 'exponentielle'),
      found(after('Factorial', '!', 'n!'), 'factorial', 'factorielle'),
      letter('Pi', 'π'),
      found(letter('At most', '≤'), 'at most', 'less or equal, au plus, inférieur ou égal'),
      found(letter('At least', '≥'), 'at least', 'greater or equal, au moins, supérieur ou égal'),
      found(letter('Different from', '≠'), 'different', 'not equal, différent'),
      word('sin', 'Sine, in radians or 90°'),
      word('cos', 'Cosine, in radians or 90°'),
      word('tan', 'Tangent, in radians or 90°'),
      word('ln', 'Natural logarithm'),
      word('log', 'Logarithm to the base 10'),
      word('round', 'To the nearest'),
      word('if', 'One or the other: test, then, else', '|; |; |'),
    ],
  },
  {
    name: 'Calculus',
    shapes: [
      found(
        drawn('Integral, with its bounds', 'int(|; x = |..|)'),
        'int',
        'integral, area, antiderivative, intégrale, aire, primitive',
      ),
      found(drawn('Sum, with its bounds', 'sum(|; k = |..|)'), 'sum of', 'series, somme, série'),
      found(drawn('Product, with its bounds', 'product(|; k = |..|)'), 'product of', 'produit'),
      found(drawn('Limit', 'lim(|; x -> |)'), 'lim', 'limit, limite'),
      found(
        drawn('Derivative', 'd/dx (|)'),
        'd/dx',
        'derivative, slope, rate of change, dérivée, pente, taux de variation',
      ),
      found(
        drawn('Partial derivative', 'partial (|)/partial x'),
        'partial',
        'partial derivative, dérivée partielle',
      ),
      found(drawn('Function of x', 'x -> (|)'), 'function', 'fonction'),
      found({ ...letter('Infinity', '∞'), sample: '∞' }, 'infinity', 'infini'),
      found(drawn('A vector', 'vec(|)'), 'vec', 'vector, arrow, vecteur, flèche'),
      found(drawn('Its rate in time', 'dot(|)'), 'dot', 'point'),
      found(drawn('Gradient', 'grad(|)'), 'grad', 'gradient, nabla'),
      found(drawn('Divergence', 'div(|)'), 'div', 'divergence, nabla'),
      found(drawn('Curl', 'curl(|)'), 'curl', 'nabla, rotationnel'),
    ],
  },
  {
    name: 'Algebra',
    shapes: [
      word('solve', 'What a letter is worth: an equation, then the letter', '| = |; x'),
      found(
        { note: 'Several equations at once', put: 'solve([|; |]; [x; y])', word: '{ f, g' },
        'system',
        'équations, equations, système',
      ),
      word('simplify', 'The same, shorter'),
      word('expand', 'The same without brackets'),
      word('factor', 'The same as a product'),
      word('collect', 'By powers of a letter', '|; x'),
      word('together', 'One fraction'),
      word('apart', 'Simple fractions added', '|; x'),
      word('substitute', 'Something in place of a letter', '|; x = |'),
      word('derive', 'The derivative by a letter', '|; x'),
      word('integrate', 'A function it is the derivative of', '|; x'),
      word('limit', 'Where it goes as a letter goes somewhere', '|; x -> |'),
      word('series', 'Powers of a letter, near a place', '|; x = |; 6'),
      word('nsolve', 'Solutions as decimals', '| = |; x'),
      found(
        letter('Imaginary unit, the square root of -1', 'i'),
        'i',
        'imaginary, complex, unité imaginaire, complexe',
      ),
      word('re', 'Real part of a complex number'),
      word('im', 'Imaginary part of a complex number'),
      word('arg', 'Angle of a complex number'),
      word('conj', 'A complex number with its imaginary part turned over'),
    ],
  },
  {
    name: 'Statistics',
    shapes: [
      found(drawn('List of values', '[|]'), 'list', 'data, liste, données'),
      found(drawn('Numbers from 1 to another', '[1..|]'), 'sequence', 'from 1 to, suite, de 1 à'),
      word('mean', 'Mean'),
      word('median', 'The middle one'),
      word('stdev', 'Standard deviation'),
      word('var', 'Variance'),
      word('quantile', 'Quantile: values, then the share below it', '|; |'),
      word('iqr', 'Spread of the middle half'),
      word('mode', 'The most frequent'),
      word('range', 'From the smallest to the largest'),
      word('min', 'The smallest'),
      word('max', 'The largest'),
      word('sum', 'Adds them'),
      word('count', 'How many'),
      word('weighted mean', 'Mean by weight: values, then weights', '|; |'),
      word('sort', 'From the smallest to the largest'),
      word('filter', 'The values for which a test is true', '|; t -> t < |'),
      word('map', 'A function of each value', '|; t -> |'),
      word('unique', 'Each value once'),
      word('cumsum', 'Each value added to those before it'),
      word('diff', 'How far each value is from the one before'),
      word('corr', 'How two lists go together', '|; |'),
      word('linfit', 'The line fitted to two lists', '|; |'),
      word('r2', 'How well a fit follows its values'),
      word('normal', 'The normal law: its mean, then its standard deviation', '|; |'),
      word('cdf', 'How likely a value is not over another: a law, then the value', '|; |'),
      word('inverse', 'The value a share of them is under: a law, then the share', '|; |'),
      word('sample', 'Values drawn by chance: a law, then how many', '|; |'),
      word('ttest', 'Whether two means differ: two lists, or a list then a mean', '|; |'),
      word('ztest', 'The same, the spread being known: a list, a mean, a deviation', '|; |; |'),
      word('chi2test', 'Whether counts differ from those expected', '|; |'),
    ],
  },
  {
    name: 'Plots',
    shapes: [
      word('plot', 'The curve of a formula'),
      found(
        { note: 'Where an equation holds', put: 'plot(| = |)', word: 'f = g' },
        'equation',
        'implicit, circle, cercle, équation, implicite',
      ),
      found(
        { note: 'Where an inequality holds', put: 'plot(y < |)', word: 'y < f' },
        'region',
        'inequality, région, inéquation, zone',
      ),
      found(
        { note: 'A path followed by a letter', put: 'plot((|; |); t = 0..2 pi)', word: '(x; y)' },
        'path',
        'parametric, trajectory, paramétrique, trajectoire, chemin',
      ),
      found(
        {
          note: 'The surface of a formula',
          put: 'plot3d(|; x = -5..5; y = -5..5)',
          word: 'plot3d',
        },
        'surface',
        '3d, relief, three dimensions, trois dimensions',
      ),
      found(
        {
          note: 'A surface followed by two letters',
          put: 'plot3d((|; |; |); u = 0..2 pi; v = 0..2 pi)',
          word: '(x; y; z)',
        },
        'parametric surface',
        'torus, sphere, tore, sphère, paramétrique',
      ),
      word('polar', 'How far from the centre, by the angle θ'),
      word('points', 'Two lists as dots', '|; |'),
      word('line', 'Two lists as a broken line', '|; |'),
      word('scatter', 'A cloud and its line', '|; |; fit = linear'),
      word('bars', 'A bar a value'),
      word('histogram', 'How many values are in each range'),
      word('boxplot', 'The median, the middle half and the extremes'),
      word('pie', 'The shares of a whole'),
    ],
  },
  {
    name: 'Greek',
    shapes: GREEK.split(',').map((one) => {
      const [sign = '', name = ''] = one.split(' ');
      return letter(name, sign);
    }),
  },
];

/** The shapes found by their name. */
export const NAMED: readonly (Shape & { name: string })[] = TABS.flatMap(({ shapes }) =>
  shapes.flatMap((shape) => (shape.name === undefined ? [] : { ...shape, name: shape.name })),
);

/** The formulas the tiles draw. */
export const SHAPE_SAMPLES: readonly string[] = TABS.flatMap(({ shapes }) =>
  shapes.flatMap(({ sample }) => sample ?? []),
);

const NAME = /[\p{L}\p{N}_]/u;
// One name or number, with the signs of its piece: no bracket is needed around it
const ALONE = /^[\p{L}\p{N}_.\u2060-\u2064\u206F]+$/u;

/**
 * placeShape
 *
 * Args:    typed: a formula; from, to: what is selected in it, or the caret twice; shape: the one pressed
 * Returns: what it writes there: what is selected goes in its first box, and the caret in the next one, after the shape
 *          when none is left. Before "=", it is put at the end
 */
export function placeShape(typed: string, from: number, to: number, shape: Shape): Written {
  const text = masked(typed);
  const [start, end] = from <= text.indexOf('=') ? [typed.length, typed.length] : [from, to];
  const selected = typed.slice(start, end).trim();
  const form =
    shape.alone !== undefined && (selected !== '' || expectsValue(typed, start))
      ? shape.alone
      : shape.put;
  const [head = '', ...boxes] = form.split('|');
  const left = selected !== '' && boxes.length > 0;
  let written = head;
  let caret: number | undefined;

  for (const [at, tail] of boxes.entries()) {
    if (at === 0 && left) {
      const bare = head === '(' && tail.length > 1 && ALONE.test(selected);
      written = bare ? selected + tail.slice(1) : head + selected + tail;
    } else {
      caret ??= written.length;
      written += tail;
    }
  }

  // Two names side by side would be one: "a" then "sqrt(…)"
  const gap = NAME.test(text[start - 1] ?? '') && NAME.test(written[0] ?? '') ? ' ' : '';
  return {
    start,
    end,
    text: gap + written,
    caret: start + gap.length + (caret ?? written.length),
  };
}

/**
 * shapeFor
 *
 * Args:    typed: a formula; from, to: the word in it that the shape was found by; shape: the one taken
 * Returns: what the shape writes in its place; one that goes on a value ("squared") is put against it
 */
export function shapeFor(typed: string, from: number, to: number, shape: Shape): Written {
  const before = typed.slice(0, from);
  const against = shape.alone !== undefined && !expectsValue(typed, from);
  const start = against ? before.trimEnd().length : from;
  const next = placeShape(typed.slice(0, start) + typed.slice(to), start, start, shape);
  return { ...next, end: to };
}
