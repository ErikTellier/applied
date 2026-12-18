// The variables pages' lines as the API gives them (docs/specs/variables-pages.md, step 1, and
// docs/specs/formulas.md, step 2): a line's place (its page and section), what its cell of "Value or
// formula" shows, its result as the server's engine calculated it, the sections of the pages, and the
// calculations that write nothing: a trial (a slider dragged, a formula being typed), the curve of
// "Try a range" and what uses a page before it is deleted. Kept apart from variables.ts, which the
// whiteboard's first script loads, so that a whiteboard does not carry the page's code.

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
  number?: number;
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

  for (const key of ['text', 'unit', 'error', 'letter'] as const) {
    const given = value[key];

    if (typeof given === 'string') {
      result[key] = given;
    }
  }

  for (const key of ['number', 'value', 'cases', 'from', 'first', 'waits'] as const) {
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
          },
        ]
      : [],
  );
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
 * Args:    lines: a value or a formula for each line, as typed in its cell
 * Returns: the results of the lines given and of every line they change, by id; nothing is written
 *          (POST /v1/variables/trial); throws the refusal's message
 */
export async function tryLines(
  lines: readonly { id: number; input: string }[],
): Promise<Map<number, LineResult>> {
  const answer = await call('POST', '/v1/variables/trial', { lines });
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
