// The project's variables as the API gives and takes them (docs/specs/variables-and-prefabs.md,
// step 2): the list the board's description carries, the sets that make, change and delete them,
// the links of bricks to numbers and styles, the colours a page paints with and a colour changed
// on a whole page. The server keeps them; the page reads them back with the description.
import { hexOf, parseHex } from '@applied/contracts/brick';

import {
  sightOf,
  parseArrowLines,
  parseCases,
  parseResult,
  parseSections,
  type ArrowLine,
  type CasesChange,
  type LineResult,
  type PageCase,
  type PlotSight,
  type ResultForm,
  type SectionChange,
  type VariableSection,
} from './lines.js';
import { KEEPALIVE_MAX, withLocal, withPoints } from './typed-numbers.js';

/** A variable's kind: a test is a formula that ends in true or false (docs/specs/formulas.md). */
type VariableKind = 'colour' | 'number' | 'textStyle' | 'test';

/**
 * VariableStyle
 *
 * Usage:  a text style variable's values: the brick's font (family and weight), its size in units
 * and its line height (0 for the text's own, else percent).
 */
export interface VariableStyle {
  font: number;
  size: number;
  lineHeight: number;
}

/**
 * Variable
 *
 * Usage:  a variable: its id, whole name ("Brand/Main": "/" makes groups), kind and place; a
 * colour's board id (the paint its bricks hold), value and dark value (0xRRGGBBAA, undefined for
 * the same in both); a number's value; a style's values; the page whose colours or styles it was.
 */
export interface Variable {
  id: number;
  name: string;
  kind: VariableKind;
  ord: number;
  colour?: number;
  rgba?: number;
  dark?: number;
  number?: number;
  style?: VariableStyle;
  page?: number;
  /** Its variables page and its section there; its own name in the section ("Main"). */
  home?: number;
  section?: number;
  line?: string;
  /** What a person calls it, when that is not its name: "" for a block without a title, or the title it
   * shares with another, told apart by what they show (docs/specs/formulas-for-people.md, item 47). */
  title?: string;
  /** Its formula as its field shows it, when not as `input` says it: values between ";", the names that say
   * nothing as pieces (formula-names.ts). */
  typed?: string;
  /** Whether it is calculated without its units. */
  /** How its result is shown when it is known exactly, both ways when left out. */
  form?: ResultForm;
  loose?: boolean;
  /** What its plot was zoomed or panned to, and how its surface was turned (docs/specs/plots-and-algebra.md, items
   * 14 and 15c). */
  view?: PlotSight;
  /** A formula only written, never calculated; a value nobody has filled yet
   * (docs/specs/formulas-for-people.md, items 16 and 31). */
  written?: boolean;
  empty?: boolean;
  /** What its cell of "Value or formula" shows to be changed: "10 nF", "= Rf * C", "#FF6B3D". */
  input?: string;
  /** A number's or a test's formula, with names as read from its place; a number's unit; a note. */
  formula?: string;
  unit?: string;
  note?: string;
  /** A number's or a test's result, as the server's engine calculated it. */
  result?: LineResult;
  /** The lines its formula reads, by id. */
  reads?: number[];
  /** What a value given may be off by, as typed: "2 %", "0.1 mm" (docs/specs/formulas.md, item 36). */
  tolerance?: string;
  /** The blocks of whiteboards that show it: the brick, the parts shown, whether the line is its own. */
  blocks?: LineBlock[];
  /** The texts with it among their words (docs/specs/formulas-for-people.md, item 35): the brick, the number of the formula
   * there, the parts shown. */
  texts?: { brick: number; run: number; shown: number }[];
  /** The objects a test watches, outlined in red while it is false. */
  watches?: number[];
  /** In a calculation or a copy of one: what it is there, told or read from the line
   * (docs/specs/formulas.md, item 27); the line of the calculation a copy's follows. */
  part?: LinePart;
  source?: number;
  /** In a calculation: the arrows it gives its value to, and whether each arrow may have its own. */
  given?: 'arriving' | 'leaving';
  perArrow?: boolean;
  /** What it is in the page's cases that are not in use, by their id, where it differs. */
  cases?: Record<string, { input?: string; result?: LineResult }>;
}

/** What a line is in a calculation: an input is each copy's own, a result is shown in its block. */
export type LinePart = 'input' | 'step' | 'result';

// What a line is in the page's other cases
function casesOf(value: unknown): NonNullable<Variable['cases']> | undefined {
  return isRecord(value)
    ? Object.fromEntries(
        Object.entries(value).flatMap(([id, told]) => {
          const result = isRecord(told) ? parseResult(told['result']) : undefined;
          return isRecord(told)
            ? [
                [
                  id,
                  {
                    ...(typeof told['input'] === 'string'
                      ? { input: withLocal(told['input']) }
                      : {}),
                    ...(result ? { result } : {}),
                  },
                ],
              ]
            : [];
        }),
      )
    : undefined;
}

/**
 * LineBlock
 *
 * Usage:  a block that shows a line (docs/specs/formulas.md, step 3): its brick's id, the parts shown
 * (1 the name, 2 the formula, 4 the result, added), and whether the line was made with the block.
 */
export interface LineBlock {
  brick: number;
  shown: number;
  own: boolean;
  /** A box whose text is the value, read by a formula: it looks and is written in as any other. */
  plain?: boolean;
}

// The blocks of a line's `blocks`, those it can read
function blocksOf(value: unknown): LineBlock[] {
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) && isInteger(entry['brick']) && isInteger(entry['shown'])
          ? [
              {
                brick: entry['brick'],
                shown: entry['shown'],
                own: entry['own'] === true,
                ...(entry['plain'] === true ? { plain: true } : {}),
              },
            ]
          : [],
      )
    : [];
}

// The texts of a line's `texts`, those it can read
const textsOf = (value: unknown): NonNullable<Variable['texts']> =>
  Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) &&
        isInteger(entry['brick']) &&
        isInteger(entry['run']) &&
        isInteger(entry['shown'])
          ? [{ brick: entry['brick'], run: entry['run'], shown: entry['shown'] }]
          : [],
      )
    : [];

/**
 * Link
 *
 * Usage:  a brick's field following a variable, undefined (null as sent) for none.
 */
export interface Link {
  brick: number;
  field: string;
  variable: number | null;
}

/**
 * PageColour
 *
 * Usage:  a colour a page paints with: its paint (a board colour's id, or a theme's index in the
 * row of its field), its row ('own' for the board's colours, 'fill' or 'color' for the theme's),
 * its value (0xRRGGBBAA) and how many objects paint with it.
 */
export interface UsedColour {
  paint: number;
  row: 'own' | 'fill' | 'color';
  rgba: number;
  count: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown): value is number => Number.isInteger(value);

/**
 * parseVariables
 *
 * Args:    value: the description's `variables`, or an answer's
 * Returns: the variables it lists, one it cannot read left out; undefined from an API without them
 */
function parseVariables(value: unknown): Variable[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const variables: Variable[] = [];

  for (const entry of value) {
    if (
      !isRecord(entry) ||
      !isInteger(entry['id']) ||
      typeof entry['name'] !== 'string' ||
      !['colour', 'number', 'textStyle', 'test'].includes(String(entry['kind']))
    ) {
      continue;
    }

    const kind = entry['kind'] as VariableKind;
    const variable: Variable = {
      id: entry['id'],
      name: entry['name'],
      kind,
      ord: isInteger(entry['ord']) ? entry['ord'] : 0,
    };

    if (isInteger(entry['page'])) {
      variable.page = entry['page'];
    }

    for (const key of ['home', 'section'] as const) {
      const given = entry[key];

      if (isInteger(given)) {
        variable[key] = given;
      }
    }

    for (const key of ['line', 'title', 'unit', 'note'] as const) {
      const given = entry[key];

      if (typeof given === 'string') {
        variable[key] = given;
      }
    }

    // As this PC writes numbers: what is typed goes back with points
    for (const key of ['input', 'typed', 'formula', 'tolerance'] as const) {
      const given = entry[key];

      if (typeof given === 'string') {
        variable[key] = withLocal(given);
      }
    }

    for (const key of ['loose', 'written', 'empty'] as const) {
      if (entry[key] === true) {
        variable[key] = true;
      }
    }

    if (entry['form'] === 'exact' || entry['form'] === 'decimal') {
      variable.form = entry['form'];
    }

    const view = sightOf(entry['view']);

    if (view) {
      variable.view = view;
    }

    const reads = entry['reads'];

    if (Array.isArray(reads)) {
      variable.reads = reads.filter(isInteger);
    }

    if (entry['blocks'] !== undefined) {
      variable.blocks = blocksOf(entry['blocks']);
    }

    if (entry['texts'] !== undefined) {
      variable.texts = textsOf(entry['texts']);
    }

    const part = entry['part'];

    if (part === 'input' || part === 'step' || part === 'result') {
      variable.part = part;
    }

    const toArrows = entry['given'];

    if (toArrows === 'arriving' || toArrows === 'leaving') {
      variable.given = toArrows;
    }

    if (entry['perArrow'] === true) {
      variable.perArrow = true;
    }

    if (isInteger(entry['source'])) {
      variable.source = entry['source'];
    }

    const cases = casesOf(entry['cases']);

    if (cases) {
      variable.cases = cases;
    }

    if (Array.isArray(entry['watches'])) {
      variable.watches = entry['watches'].filter(isInteger);
    }

    const result = parseResult(entry['result']);

    if (result) {
      variable.result = result;
    }

    if (kind === 'colour') {
      const rgba = typeof entry['value'] === 'string' ? parseHex(entry['value']) : undefined;
      const dark = typeof entry['dark'] === 'string' ? parseHex(entry['dark']) : undefined;

      if (!isInteger(entry['colour']) || rgba === undefined) {
        continue;
      }

      variable.colour = entry['colour'];
      variable.rgba = rgba;

      if (dark !== undefined) {
        variable.dark = dark;
      }
    } else if (kind === 'number') {
      // A value to fill, or a formula only written, has none
      if (typeof entry['value'] === 'number') {
        variable.number = entry['value'];
      } else if (!variable.empty && !variable.written) {
        continue;
      }
    } else if (kind === 'test') {
      // A test has no value of its own: its result says whether it holds
    } else {
      const style = entry['value'];

      if (!isRecord(style) || typeof style['size'] !== 'number') {
        continue;
      }

      variable.style = {
        font: isInteger(style['font']) ? style['font'] : 0,
        size: style['size'],
        lineHeight: isInteger(style['lineHeight']) ? style['lineHeight'] : 0,
      };
    }

    variables.push(variable);
  }

  return variables;
}

// The list of variables the API last gave, and its stamp: what it is asked to send the differences from
let listed: { stamp: string; list: readonly Variable[] } | undefined;

/**
 * ListedVariables
 *
 * Usage:  a list of variables the page has, by the stamp the API gave it with: sent with a request
 *         (`known`), whose answer may then hold the lines that differ from it alone.
 */
export type ListedVariables = NonNullable<typeof listed>;

/**
 * listedVariables
 *
 * Returns: the last list the API gave, undefined before any or from an API that stamps none
 */
export const listedVariables = (): ListedVariables | undefined => listed;

// More lines than this are read in a task of their own, before that which shows them
const READ_AT_ONCE = 200;

// The lines an answer gives: those that differ from the list known, else all of them
const givenLines = (
  { variables, variablesChanged: differing }: Record<string, unknown>,
  known: ListedVariables | undefined,
): unknown => (known && Array.isArray(differing) ? differing : variables);

/**
 * readVariables
 *
 * Args:    answer: a description, or the answer to a change; known: the list the request named, taken
 *          when it was sent; read: its lines (givenLines), when they are read already
 * Returns: its variables, whole: its `variables`, or the list known with its `variablesChanged` in
 *          their places, every other line being the same object as before; undefined from an API
 *          without them
 * Purpose: a project of 10 000 lines weighs 3 MB, a frame or two to read; a value changed, or nothing,
 *          is read in a millisecond
 */
export function readVariables(
  answer: Record<string, unknown>,
  known: ListedVariables | undefined,
  read = parseVariables(givenLines(answer, known)),
): Variable[] | undefined {
  const stamp = answer['variablesStamp'];
  const given = givenLines(answer, known);
  let list = read;

  if (known && read && given === answer['variablesChanged']) {
    const changed = new Map(read.map((variable) => [variable.id, variable]));
    list = known.list.map((variable) => changed.get(variable.id) ?? variable);
  }

  // One line this front cannot read, and the list is not the one the API stamped: it is asked whole
  listed =
    typeof stamp === 'string' && list && Array.isArray(given) && read?.length === given.length
      ? { stamp, list }
      : undefined;

  return list;
}

// A request answered with JSON, its refusal's message thrown
async function call(method: string, url: string, body?: unknown): Promise<unknown> {
  const text = body === undefined ? null : JSON.stringify(body);
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: text,
    // What is typed as the page goes is kept too
    keepalive: method === 'POST' && text !== null && text.length < KEEPALIVE_MAX,
  });
  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      isRecord(answer) && typeof answer['message'] === 'string' ? answer['message'] : '';
    throw new Error(message || `${method} ${url} answered ${String(response.status)}.`);
  }

  return answer;
}

/**
 * VariableChange
 *
 * Usage:  a variable made or changed: its id to change one (or to give back one deleted, with its
 * colour's board id), else its name, kind and value to make one; each other field changes alone.
 */
export interface VariableChange {
  id?: number;
  name?: string;
  kind?: VariableKind;
  value?: string | number | VariableStyle;
  dark?: string | null;
  ord?: number;
  colour?: number;
  page?: number;
  /** A line of a variables page: its page or its section (a move, when changed), its own name. */
  home?: number;
  section?: number;
  /** With `home`: one of the sections offered by a page that has none yet, made with the line. */
  offered?: string;
  line?: string;
  /** Its cell as typed: a number with its unit, a colour, or a formula (an "=" first makes one). */
  input?: string;
  /** The field at the end of a section: "tau = Rf * C", "C = 10 nF", or a test alone. */
  text?: string;
  /** A formula typed with names, null to make it a value again (with `value` or `input`). */
  formula?: string | null;
  /** A formula as the server stored it, with ids: a line given back by an undo. */
  stored?: string;
  unit?: string | null;
  /** How its result is shown when it is known exactly. */
  form?: ResultForm;
  /** Whether it is calculated without its units. */
  loose?: boolean;
  /** Whether it is only written, and a value put back to fill. */
  written?: boolean;
  empty?: boolean;
  /** What a person calls it when that is not its name: a line given back by an undo. */
  title?: string | null;
  note?: string | null;
  /** What a value may be off by, "2 %" or "0.1 mm"; null for nothing. */
  tolerance?: string | null;
  /** Its marks in a calculation (Variable); null to have it read from the line. */
  part?: LinePart | null;
  given?: 'arriving' | 'leaving' | null;
  perArrow?: boolean;
  /** The line of the calculation it follows: a copy's line given back by an undo. */
  source?: number;
}

/**
 * VariablesSaved
 *
 * Usage:  the answer to a set: every variable, those made in the order given, the last change
 * written on a brick that follows one, and the links a deletion cut.
 */
export interface VariablesSaved {
  variables: Variable[];
  created: number[];
  /** The values to fill, made for the letters of a formula. */
  filled: number[];
  seq: number;
  links: Link[];
  /** The variables pages' sections, and those made in the order given. */
  sections: VariableSection[];
  /** The arrows that carry a value, and the pages' cases. */
  arrows: ArrowLine[];
  cases: PageCase[];
  createdSections: number[];
  /** The variables pages the server made for variables given no page (a project without any). */
  createdPages: number[];
}

/**
 * saveVariables
 *
 * Args:    variables: those made or changed; deleted: the ids deleted; sections: sections made or
 *          changed, and those deleted (empty ones), in the same step; cases: pages' cases set whole
 * Returns: the answer (POST /v1/variables); throws the refusal's message
 */
export async function saveVariables(
  variables: readonly VariableChange[],
  deleted: readonly number[] = [],
  sections: { set?: readonly SectionChange[]; delete?: readonly number[] } = {},
  cases: readonly CasesChange[] = [],
  fill = false,
): Promise<VariablesSaved> {
  const known = listedVariables();
  const answer = await call('POST', '/v1/variables', {
    ...(known ? { known: known.stamp } : {}),
    variables: variables.map((variable) => ({
      ...variable,
      ...(variable.input === undefined ? {} : { input: withPoints(variable.input) }),
      ...(variable.text === undefined ? {} : { text: withPoints(variable.text) }),
      ...(typeof variable.formula === 'string' ? { formula: withPoints(variable.formula) } : {}),
      ...(typeof variable.tolerance === 'string'
        ? { tolerance: withPoints(variable.tolerance) }
        : {}),
    })),
    ...(fill ? { fill: true } : {}),
    delete: deleted,
    sections: sections.set ?? [],
    deleteSections: sections.delete ?? [],
    ...(cases.length > 0
      ? {
          cases: cases.map((of) => ({
            ...of,
            cases: of.cases.map((one) => ({
              ...one,
              values: Object.fromEntries(
                Object.entries(one.values).map(([id, value]) => [id, withPoints(value)]),
              ),
            })),
          })),
        }
      : {}),
  });

  if (!isRecord(answer)) {
    throw new Error('POST /v1/variables answered a body of another shape.');
  }

  // Read, then shown in a task of its own: a thousand lines that follow the one changed take several
  // milliseconds each way, and a frame passes between the two
  const read = parseVariables(givenLines(answer, known));

  if (read && read.length > READ_AT_ONCE) {
    await new Promise((resolve) => setTimeout(resolve));
  }

  return {
    variables: readVariables(answer, known, read) ?? [],
    created: Array.isArray(answer['created']) ? answer['created'].filter(isInteger) : [],
    filled: Array.isArray(answer['filled']) ? answer['filled'].filter(isInteger) : [],
    seq: isInteger(answer['seq']) ? answer['seq'] : 0,
    links: parseLinks(answer['links']),
    sections: parseSections(answer['sections']),
    arrows: parseArrowLines(answer['arrows']),
    cases: parseCases(answer['cases']),
    createdSections: Array.isArray(answer['createdSections'])
      ? answer['createdSections'].filter(isInteger)
      : [],
    createdPages: Array.isArray(answer['createdPages'])
      ? answer['createdPages'].filter(isInteger)
      : [],
  };
}

function parseLinks(value: unknown): Link[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((link) =>
    isRecord(link) && isInteger(link['brick']) && typeof link['field'] === 'string'
      ? [
          {
            brick: link['brick'],
            field: link['field'],
            variable: isInteger(link['variable']) ? link['variable'] : null,
          },
        ]
      : [],
  );
}

/**
 * fetchLinks
 *
 * Args:    bricks: ids
 * Returns: their links to numbers and styles (GET /v1/links)
 */
export async function fetchLinks(bricks: readonly number[]): Promise<Link[]> {
  if (bricks.length === 0) {
    return [];
  }

  const answer = await call('GET', `/v1/links?bricks=${bricks.join(',')}`);
  return parseLinks(isRecord(answer) ? answer['links'] : undefined);
}

/**
 * saveLinks
 *
 * Args:    links: set (a variable) or cut (null)
 * Returns: the links as they were, for an undo (POST /v1/links); the variable's value is written on
 *          each brick linked by the server
 */
export async function saveLinks(links: readonly Link[]): Promise<Link[]> {
  const answer = await call('POST', '/v1/links', { set: links });
  return parseLinks(isRecord(answer) ? answer['before'] : undefined);
}

/**
 * Recoloured
 *
 * Usage:  a page recoloured: the paint its objects now hold, the bricks and arrows rewritten (none
 * when the colour's own row changed) and the last change written.
 */
export interface Recoloured {
  paint: number;
  bricks: number[];
  arrows: number[];
  seq: number;
}

/**
 * recolourPage
 *
 * Args:    page: its id; from: the colour changed; to: its new value, 0xRRGGBBAA, or a paint the
 *          board holds (a colour variable's, put in its place); only: the bricks and arrows to
 *          rewrite (an undo's), all of the page's that paint with it when left out
 * Returns: what the server did (POST /v1/pages/:id/recolour)
 */
export async function recolourPage(
  page: number,
  from: Pick<UsedColour, 'paint' | 'row'>,
  to: number | { paint: number },
  only?: { bricks: readonly number[]; arrows: readonly number[] },
): Promise<Recoloured> {
  const answer = await call('POST', `/v1/pages/${String(page)}/recolour`, {
    paint: from.paint,
    row: from.row,
    to: typeof to === 'number' ? hexOf(to) : to.paint,
    only: only ?? null,
  });

  if (!isRecord(answer) || !isInteger(answer['paint'])) {
    throw new Error('POST /v1/pages/:id/recolour answered a body of another shape.');
  }

  const ids = (value: unknown): number[] => (Array.isArray(value) ? value.filter(isInteger) : []);

  return {
    paint: answer['paint'],
    bricks: ids(answer['bricks']),
    arrows: ids(answer['arrows']),
    seq: isInteger(answer['seq']) ? answer['seq'] : 0,
  };
}
