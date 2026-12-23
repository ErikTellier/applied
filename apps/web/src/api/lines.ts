// The variables pages' lines as the API gives them (docs/specs/variables-pages.md, step 1, and
// docs/specs/formulas.md, step 2): a line's place (its page and section), what its cell of "Value or
// formula" shows, its result as the server's engine calculated it, and the sections of the
// pages. What the panels ask for is in line-lookups.ts, so that a whiteboard's first script does not carry it.
import { withLocal } from './typed-numbers.js';

/**
 * LineResult
 *
 * Usage:  a line's result as the engine gives it: its text ("150 Ω"), the number in the unit
 * shown and that unit; for a test, whether it holds and, over a range, how many cases, the first
 * value of the range, the first case that fails and those that fail (the first thousand); else the words of what went wrong, the line it waits for, the loop it is in, or where in
 * the formula it could not be read ([start, end], in characters).
 */
export interface LineResult {
  text?: string;
  number?: string;
  unit?: string;
  value?: number;
  test?: boolean;
  cases?: number;
  letter?: string;
  from?: number;
  first?: number;
  fails?: number[];
  error?: string;
  waits?: number;
  loop?: number[];
  at?: [number, number];
  /** An error that is a formula not ended yet: it waits, and is no fault. */
  unfinished?: boolean;
  /** A name found nowhere, and the one it looks like. */
  near?: [string, string];
  /** A fault of two units that do not go together: it may be calculated without units. */
  units?: boolean;
  /** What a formula tried calculates that a person may not expect, with what to write instead. */
  note?: string;
  /** What it may be, the values it depends on off by their tolerances: from, to, in its unit. */
  range?: [string, string];
  /** A test that depends on a tolerance: whether it holds in every case, and the case that fails. */
  verdict?: 'holds' | 'fails' | 'unsure';
  worst?: string[];
  /** A formula tried, as on paper (board.set-formula.ts), and where its parts are: left, top from its first
   * baseline, width and height for a size of 1, then from where to where in what is typed. */
  set?: string;
  spots?: Spot[];
  /** Only written: it has no result, and no fault. */
  written?: boolean;
  /** The names nobody has made, which become values to fill once the formula is ended. */
  letters?: string[];
  /** A value nobody has filled yet; and those a formula waits for, by their lines. */
  empty?: boolean;
  fill?: number[];
  /** A list's first values (numbers in the unit it is shown in, or tests) and how many it has. */
  list?: { count: number; values: (number | boolean)[]; tests: boolean };
  /** A plot as its block's text holds it (board.plot.ts), and what it shows: the ends of x and of y, in the SI's. */
  plot?: string;
  view?: PlotEnds;
  /** A function's letters, and how many times it was derived (f' is 1). */
  function?: { letters: string[]; order: number };
  /** A number known exactly, "2√2", and as it is typed (docs/specs/plots-and-algebra.md, item 26); or found by
   * numbers alone, no closed form being found. */
  exact?: string;
  typed?: string;
  calculated?: boolean;
  /** What an algebra function gives when it is no number: it drawn as a formula, and whether it is the solutions of an
   * equation rather than an expression. */
  answer?: { set: string; typed: string; solution: boolean };
}

/** How a result known exactly is shown: both ways when left out. */
export type ResultForm = 'exact' | 'decimal' | 'both';

/**
 * resultWords
 *
 * Args:    result: a line's; form: how it is shown (Variable.form)
 * Returns: its result on one line, exact and as a number when it is known so: "2√2 ≈ 2.828"
 */
export function resultWords(
  result: LineResult | undefined,
  form: ResultForm = 'both',
): string | undefined {
  if (result?.exact !== undefined && form !== 'decimal') {
    return form === 'exact' ? result.exact : `${result.exact} ≈ ${result.text ?? ''}`;
  }

  return result?.calculated === true ? `≈ ${result.text ?? ''}` : result?.text;
}

/** The ends of a plot's x, then those of its y. */
export type PlotEnds = [left: number, right: number, bottom: number, top: number];

/** What a plot was left showing: its ends; for a surface, those of x and of y, null for its formula's own, then how it is
 * turned and tilted, in radians. */
export type PlotSight =
  | PlotEnds
  | [
      left: number | null,
      right: number | null,
      bottom: number | null,
      top: number | null,
      turn: number,
      tilt: number,
    ];

/** A part of a formula set, and where it is in what is typed (LineResult.spots). */
export type Spot = [
  left: number,
  top: number,
  width: number,
  height: number,
  start: number,
  end: number,
];

/**
 * waiting
 *
 * Args:    result: a line's
 * Returns: whether what it says is no fault: a formula half typed, or one whose values are to fill
 */
export const waiting = (result: LineResult): boolean =>
  result.unfinished === true ||
  result.empty === true ||
  result.letters !== undefined ||
  result.fill !== undefined;

/**
 * ArrowLine
 *
 * Usage:  what an arrow carries (docs/specs/formulas.md, items 30 to 33): its id and the value; the line
 * that gives it, its label's own formula's line, whether a person wrote its label; and the inputs it may
 * have for itself: the block's line, the calculation's, and its own value when it has one.
 */
export interface ArrowLine {
  arrow: number;
  result: LineResult;
  giver?: number;
  line?: number;
  hand?: boolean;
  inputs: { line: number; source: number; input?: string }[];
}

/**
 * PageCase
 *
 * Usage:  a case of a variables page (docs/specs/variables-pages.md, items 20 and 21): its name, whether
 * it is the one in use, whose values the lines hold, and the values that are not the same in all, by line.
 */
export interface PageCase {
  id: number;
  page: number;
  name: string;
  inUse: boolean;
  values: Record<string, string>;
}

/**
 * CasesChange
 *
 * Usage:  a page's cases set whole: none, or two to eight; a case made has no id yet.
 */
export interface CasesChange {
  page: number;
  cases: { id?: number; name: string; inUse: boolean; values: Record<string, string> }[];
}

/**
 * VariableSection
 *
 * Usage:  a section of a variables page: its page, title ("" for the untitled first one), order,
 * and whether it is a calculation or shows prefabs (steps 2 and later).
 */
export interface VariableSection {
  id: number;
  page: number;
  title: string;
  ord: number;
  calculation: boolean;
  prefabs: boolean;
  /** The calculation it is a copy of, and the block of a whiteboard that shows that copy. */
  copyOf?: number;
  brick?: number;
}

/**
 * SectionChange
 *
 * Usage:  a section made (its page and title), or changed (its id and what changes): a title
 * changed renames its lines' whole names; made with an id it does not have yet, an undo.
 */
export interface SectionChange {
  id?: number;
  page?: number;
  title?: string;
  ord?: number;
  calculation?: boolean;
  prefabs?: boolean;
  /** Made as a copy of a calculation. */
  copyOf?: number;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const isInteger = (value: unknown): value is number => Number.isInteger(value);

/**
 * endsOf
 *
 * Args:    value: a plot's `view`
 * Returns: its four ends; undefined for anything else
 */
function endsOf(value: unknown): PlotEnds | undefined {
  const [left, right, bottom, top] = Array.isArray(value) ? (value as unknown[]) : [];
  return typeof left === 'number' &&
    typeof right === 'number' &&
    typeof bottom === 'number' &&
    typeof top === 'number'
    ? [left, right, bottom, top]
    : undefined;
}

/**
 * sightOf
 *
 * Args:    value: a line's `view`
 * Returns: what its plot was zoomed to, a surface's ends of x and of y then how it is turned and tilted; undefined for
 *          anything else
 */
export function sightOf(value: unknown): PlotSight | undefined {
  const ends = endsOf(value);
  const [, , , , turn, tilt] = Array.isArray(value) ? (value as unknown[]) : [];
  return typeof turn === 'number' && typeof tilt === 'number'
    ? [...(ends ?? ([null, null, null, null] as const)), turn, tilt]
    : ends;
}

/**
 * parseResult
 *
 * Args:    value: a line's `result`, or a trial's
 * Returns: the result; undefined for a line that is not calculated (a colour, a style)
 */
export function parseResult(value: unknown): LineResult | undefined {
  if (!isRecord(value)) {
    return undefined;
  }

  const result: LineResult = {};

  for (const key of ['text', 'number', 'unit', 'error', 'letter', 'note'] as const) {
    const given = value[key];

    if (typeof given === 'string') {
      result[key] = withLocal(given);
    }
  }

  for (const key of ['value', 'cases', 'from', 'first', 'waits'] as const) {
    const given = value[key];

    if (typeof given === 'number') {
      result[key] = given;
    }
  }

  if (typeof value['test'] === 'boolean') {
    result.test = value['test'];
  }

  for (const key of ['fails', 'loop', 'fill'] as const) {
    const given = value[key];

    if (Array.isArray(given)) {
      result[key] = given.filter(isInteger);
    }
  }

  if (typeof value['plot'] === 'string') {
    result.plot = value['plot'];
  }

  const view = endsOf(value['view']);

  if (view) {
    result.view = view;
  }

  const range = value['range'];

  if (Array.isArray(range) && typeof range[0] === 'string' && typeof range[1] === 'string') {
    result.range = [withLocal(range[0]), withLocal(range[1])];
  }

  const verdict = value['verdict'];

  if (verdict === 'holds' || verdict === 'fails' || verdict === 'unsure') {
    result.verdict = verdict;
  }

  if (Array.isArray(value['worst'])) {
    result.worst = value['worst'].flatMap((one) =>
      typeof one === 'string' ? [withLocal(one)] : [],
    );
  }

  for (const key of ['units', 'unfinished', 'written', 'empty', 'calculated'] as const) {
    if (value[key] === true) {
      result[key] = true;
    }
  }

  if (typeof value['exact'] === 'string' && typeof value['typed'] === 'string') {
    result.exact = withLocal(value['exact']);
    result.typed = value['typed'];
  }

  const answer = value['answer'];

  if (
    isRecord(answer) &&
    typeof answer['set'] === 'string' &&
    typeof answer['typed'] === 'string'
  ) {
    result.answer = {
      set: answer['set'],
      typed: answer['typed'],
      solution: answer['solution'] === true,
    };
  }

  if (typeof value['set'] === 'string') {
    result.set = value['set'];
    result.spots = Array.isArray(value['spots']) ? (value['spots'] as Spot[]) : [];
  }

  if (Array.isArray(value['letters'])) {
    result.letters = value['letters'].filter((name) => typeof name === 'string');
  }

  const near = value['near'];

  if (Array.isArray(near) && typeof near[0] === 'string' && typeof near[1] === 'string') {
    result.near = [near[0], near[1]];
  }

  const at = value['at'];

  if (Array.isArray(at) && at.length === 2 && isInteger(at[0]) && isInteger(at[1])) {
    result.at = [at[0], at[1]];
  }

  // A list's first values and its count, a function's letters (docs/specs/plots-and-algebra.md, item 24)
  const list = value['list'];

  if (isRecord(list) && isInteger(list['count']) && Array.isArray(list['values'])) {
    result.list = {
      count: list['count'],
      values: list['values'].filter(
        (one): one is number | boolean => typeof one === 'number' || typeof one === 'boolean',
      ),
      tests: list['tests'] === true,
    };
  }

  const called = value['function'];

  if (isRecord(called) && Array.isArray(called['letters']) && isInteger(called['order'])) {
    result.function = {
      letters: called['letters'].filter((letter) => typeof letter === 'string'),
      order: called['order'],
    };
  }

  return result;
}

/**
 * parseSections
 *
 * Args:    value: the description's `variableSections`, or an answer's `sections`
 * Returns: the sections, by page then order; one it cannot read left out
 */
export function parseSections(value: unknown): VariableSection[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry) =>
    isRecord(entry) &&
    isInteger(entry['id']) &&
    isInteger(entry['page']) &&
    typeof entry['title'] === 'string'
      ? [
          {
            id: entry['id'],
            page: entry['page'],
            title: entry['title'],
            ord: isInteger(entry['ord']) ? entry['ord'] : 0,
            calculation: entry['calculation'] === true,
            prefabs: entry['prefabs'] === true,
            ...(isInteger(entry['copyOf']) ? { copyOf: entry['copyOf'] } : {}),
            ...(isInteger(entry['brick']) ? { brick: entry['brick'] } : {}),
          },
        ]
      : [],
  );
}

/**
 * parseArrowLines
 *
 * Args:    value: the description's `variableArrows`, or an answer's `arrows`
 * Returns: the arrows that carry a value; none when none does
 */
export function parseArrowLines(value: unknown): ArrowLine[] {
  if (!Array.isArray(value)) {
    return [];
  }

  return value.flatMap((entry): ArrowLine[] => {
    if (!isRecord(entry) || !isInteger(entry['arrow'])) {
      return [];
    }

    const inputs = Array.isArray(entry['inputs']) ? entry['inputs'] : [];

    return [
      {
        arrow: entry['arrow'],
        result: parseResult(entry['result']) ?? {},
        ...(isInteger(entry['giver']) ? { giver: entry['giver'] } : {}),
        ...(isInteger(entry['line']) ? { line: entry['line'] } : {}),
        ...(entry['hand'] === true ? { hand: true } : {}),
        inputs: inputs.flatMap((input) =>
          isRecord(input) && isInteger(input['line']) && isInteger(input['source'])
            ? [
                {
                  line: input['line'],
                  source: input['source'],
                  ...(typeof input['input'] === 'string'
                    ? { input: withLocal(input['input']) }
                    : {}),
                },
              ]
            : [],
        ),
      },
    ];
  });
}

/**
 * parseCases
 *
 * Args:    value: the description's `variableCases`, or an answer's `cases`
 * Returns: the pages' cases, in their order
 */
export function parseCases(value: unknown): PageCase[] {
  return Array.isArray(value)
    ? value.flatMap((entry) =>
        isRecord(entry) &&
        isInteger(entry['id']) &&
        isInteger(entry['page']) &&
        typeof entry['name'] === 'string'
          ? [
              {
                id: entry['id'],
                page: entry['page'],
                name: entry['name'],
                inUse: entry['inUse'] === true,
                values: isRecord(entry['values'])
                  ? Object.fromEntries(
                      Object.entries(entry['values']).flatMap(([id, value]) =>
                        typeof value === 'string' ? [[id, withLocal(value)]] : [],
                      ),
                    )
                  : {},
              },
            ]
          : [],
      )
    : [];
}

// A request answered with JSON, its refusal's message thrown
export async function call(method: string, url: string, body?: unknown): Promise<unknown> {
  const response = await fetch(url, {
    method,
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? null : JSON.stringify(body),
  });
  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message =
      isRecord(answer) && typeof answer['message'] === 'string' ? answer['message'] : '';
    throw new Error(message || `${method} ${url} answered ${String(response.status)}.`);
  }

  return answer;
}

/** A line tried on a variables page; one not made yet under an id below 0, with its page (`home`). */
export interface TriedLine {
  id: number;
  input: string;
  home?: number;
}
