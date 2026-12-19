// The variables pages' lines as the API gives them (docs/specs/variables-pages.md, step 1, and
// docs/specs/formulas.md, step 2): a line's place (its page and section), what its cell of "Value or
// formula" shows, its result as the server's engine calculated it, the sections of the pages, and the
// calculations that write nothing: a trial (a slider dragged, a formula being typed), the curve of
// "Try a range" and what uses a page before it is deleted. Kept apart from variables.ts, which the
// whiteboard's first script loads, so that a whiteboard does not carry the page's code.
import { withLocal, withPoints } from './typed-numbers.js';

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
}

/**
 * rangeWords
 *
 * Args:    result: a line's
 * Returns: the range its tolerances give it, "from 3.1 to 3.4 V"; undefined when it has none
 */
export function rangeWords(result: LineResult | undefined): string | undefined {
  return result?.range
    ? `from ${result.range[0]} to ${result.range[1]} ${result.unit ?? ''}`.trimEnd()
    : undefined;
}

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isInteger = (value: unknown): value is number => Number.isInteger(value);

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

  for (const key of ['fails', 'loop'] as const) {
    const given = value[key];

    if (Array.isArray(given)) {
      result[key] = given.filter(isInteger);
    }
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

  if (value['units'] === true) {
    result.units = true;
  }

  if (value['unfinished'] === true) {
    result.unfinished = true;
  }

  const near = value['near'];

  if (Array.isArray(near) && typeof near[0] === 'string' && typeof near[1] === 'string') {
    result.near = [near[0], near[1]];
  }

  const at = value['at'];

  if (Array.isArray(at) && at.length === 2 && isInteger(at[0]) && isInteger(at[1])) {
    result.at = [at[0], at[1]];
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
async function call(method: string, url: string, body?: unknown): Promise<unknown> {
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

/**
 * tryLines
 *
 * Args:    lines: a value or a formula for each line, as typed in its cell; within: the page's case they
 *          are tried in, the one in use when left out
 * Returns: the results of the lines given and of every line they change, by id; nothing is written
 *          (POST /v1/variables/trial); throws the refusal's message
 */
export async function tryLines(
  lines: readonly { id: number; input: string }[],
  within?: number,
): Promise<Map<number, LineResult>> {
  const answer = await call('POST', '/v1/variables/trial', {
    lines: lines.map((line) => ({ ...line, input: withPoints(line.input) })),
    ...(within === undefined ? {} : { case: within }),
  });
  const results = new Map<number, LineResult>();
  const given = isRecord(answer) ? answer['results'] : undefined;

  if (isRecord(given)) {
    for (const [id, value] of Object.entries(given)) {
      const result = parseResult(value);

      if (result) {
        results.set(Number(id), result);
      }
    }
  }

  return results;
}

/**
 * Found
 *
 * Usage:  a value found: as its cell takes it and as it is read, with what the line wanted is then.
 */
export interface Found {
  input: string;
  text: string;
  gives: LineResult;
}

/**
 * FoundValues
 *
 * Usage:  the answer of "Find a value": every value that gives what is wanted, with the nearest part sold
 * of a resistance, a capacitance or an inductance; the range searched; and the line as it is now.
 */
export interface FoundValues {
  solutions: (Found & { nearest?: Found })[];
  from: string;
  to: string;
  now: LineResult;
}

const foundOf = (value: unknown): Found[] =>
  isRecord(value) && typeof value['input'] === 'string' && typeof value['text'] === 'string'
    ? [
        {
          input: withLocal(value['input']),
          text: withLocal(value['text']),
          gives: parseResult(value['gives']) ?? {},
        },
      ]
    : [];

/**
 * findValue
 *
 * Args:    line: the formula wanted; goal: what it is to be, as typed ("0.7", "12 V"); by: the value
 *          changed; from, to: the range searched, in that value's unit, around it when left out
 * Returns: the values that give it (POST /v1/variables/find); nothing is changed
 */
export async function findValue(
  line: number,
  goal: string,
  by: number,
  from?: number,
  to?: number,
): Promise<FoundValues> {
  const answer = await call('POST', '/v1/variables/find', {
    line,
    goal,
    by,
    ...(from === undefined ? {} : { from }),
    ...(to === undefined ? {} : { to }),
  });

  if (!isRecord(answer) || !Array.isArray(answer['solutions'])) {
    throw new Error('POST /v1/variables/find answered a body of another shape.');
  }

  return {
    solutions: answer['solutions'].flatMap((entry) =>
      foundOf(entry).map((one) => {
        const [nearest] = foundOf(isRecord(entry) ? entry['nearest'] : undefined);
        return nearest ? { ...one, nearest } : one;
      }),
    ),
    from: typeof answer['from'] === 'string' ? answer['from'] : '',
    to: typeof answer['to'] === 'string' ? answer['to'] : '',
    now: parseResult(answer['now']) ?? {},
  };
}

/**
 * Curve
 *
 * Usage:  "Try a range": for each value of the line it is drawn against, the line's result and the
 * other side of the first test that compares it (null where there is none), both in `unit`; where
 * the value stands now; whether there is a limit at all. A test's curve has no results but
 * `holds`: for each value, whether the test holds there (null where it cannot be calculated).
 */
export interface Curve {
  points: [number, number | null, number | null][];
  holds?: (boolean | null)[];
  unit: string;
  xUnit: string;
  at: number | null;
  limit: boolean;
}

/**
 * fetchCurve
 *
 * Args:    line: the line drawn; of: a value given it depends on; from, to: its range, in its unit;
 *          count: the points, 200 by default
 * Returns: the curve (POST /v1/variables/curve), calculated by the engine that calculates the page
 */
export async function fetchCurve(
  line: number,
  of: number,
  from: number,
  to: number,
  count = 200,
): Promise<Curve> {
  const answer = await call('POST', '/v1/variables/curve', { line, of, from, to, count });

  if (!isRecord(answer) || !Array.isArray(answer['points'])) {
    throw new Error('POST /v1/variables/curve answered a body of another shape.');
  }

  const orNull = (value: unknown): number | null => (typeof value === 'number' ? value : null);

  const points = answer['points'].filter(
    (point): point is unknown[] => Array.isArray(point) && typeof point[0] === 'number',
  );
  const test = points.some((point) => typeof point[1] === 'boolean');

  return {
    points: points.map(
      (point) =>
        [point[0], orNull(point[1]), orNull(point[2])] as [number, number | null, number | null],
    ),
    ...(test
      ? { holds: points.map((point) => (typeof point[1] === 'boolean' ? point[1] : null)) }
      : {}),
    unit: typeof answer['unit'] === 'string' ? answer['unit'] : '',
    xUnit: typeof answer['xUnit'] === 'string' ? answer['xUnit'] : '',
    at: orNull(answer['at']),
    limit: answer['limit'] === true,
  };
}

/**
 * PageUses
 *
 * Usage:  what uses a variables page's lines: how many it holds, how many objects of any page
 *         follow them, and how many formulas of other pages read them (item 18).
 */
export interface PageUses {
  lines: number;
  objects: number;
  formulas: number;
}

/**
 * fetchPageUses
 *
 * Args:    page: a variables page's id
 * Returns: what uses its lines (GET /v1/pages/:id/uses), asked before it is deleted
 */
export async function fetchPageUses(page: number): Promise<PageUses> {
  const answer = await call('GET', `/v1/pages/${String(page)}/uses`);
  const count = (key: string): number =>
    isRecord(answer) && isInteger(answer[key]) ? answer[key] : 0;

  return { lines: count('lines'), objects: count('objects'), formulas: count('formulas') };
}

/**
 * LineUses
 *
 * Usage:  the objects that use a line, of every page: their ids, and for each page that holds some,
 * how many, which, and the box that holds them (where a press opens the page).
 */
export interface LineUses {
  bricks: number[];
  pages: PageObjects[];
}

/**
 * PageObjects
 *
 * Usage:  the objects of one page that use a line, and the box that holds them all.
 */
export interface PageObjects {
  page: number;
  count: number;
  bricks: number[];
  box?: { x: number; y: number; width: number; height: number };
}

// One page's entry of "Used by", or nothing for an entry of another shape
function pageObjectsOf(entry: unknown): PageObjects[] {
  if (!isRecord(entry) || !isInteger(entry['page']) || !isInteger(entry['count'])) {
    return [];
  }

  const bricks = entry['bricks'];
  const box = entry['box'];
  const numbers =
    isRecord(box) &&
    typeof box['x'] === 'number' &&
    typeof box['y'] === 'number' &&
    typeof box['width'] === 'number' &&
    typeof box['height'] === 'number'
      ? { x: box['x'], y: box['y'], width: box['width'], height: box['height'] }
      : undefined;

  return [
    {
      page: entry['page'],
      count: entry['count'],
      bricks: Array.isArray(bricks) ? bricks.filter(isInteger) : [],
      ...(numbers ? { box: numbers } : {}),
    },
  ];
}

/**
 * fetchLineUses
 *
 * Args:    id: a line's
 * Returns: the objects of the whole project that use it (GET /v1/variables/:id/bricks), by page
 */
export async function fetchLineUses(id: number): Promise<LineUses> {
  const answer = await call('GET', `/v1/variables/${String(id)}/bricks`);
  const bricks = isRecord(answer) ? answer['bricks'] : undefined;
  const pages = isRecord(answer) ? answer['pages'] : undefined;

  return {
    bricks: Array.isArray(bricks) ? bricks.filter(isInteger) : [],
    pages: Array.isArray(pages) ? pages.flatMap(pageObjectsOf) : [],
  };
}
