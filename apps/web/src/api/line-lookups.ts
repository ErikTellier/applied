// What the panels of the lines ask the server, nothing written: the formulas of a variables page set as on paper, "Find
// a value", the curve of "Try a range", and what uses a line (docs/specs/variables-pages.md, docs/specs/formulas.md).
// Apart from lines.ts, which the whiteboard's first script carries.
import { parseHex } from '@applied/contracts/brick';
import {
  call,
  isInteger,
  isRecord,
  parseResult,
  type LineResult,
  type TriedLine,
} from './lines.js';
import { withLocal, withPoints } from './typed-numbers.js';
import type { UsedColour } from './variables.js';

/**
 * fetchSets
 *
 * Args:    page: a variables page's id
 * Returns: its formulas as on paper, by their lines (GET /v1/variables/sets)
 */
export async function fetchSets(page: number): Promise<Map<number, string>> {
  const answer = await call('GET', `/v1/variables/sets?page=${String(page)}`);
  const sets = isRecord(answer) && isRecord(answer['sets']) ? answer['sets'] : {};

  return new Map(
    Object.entries(sets).flatMap(([id, set]) =>
      typeof set === 'string' ? [[Number(id), set] as const] : [],
    ),
  );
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

/**
 * TrialResults
 *
 * Usage:  the results of a trial, by line. Each is read when it is asked for: a slider's trial answers for
 * every line that follows, at each frame, and the page shows a few dozen of them.
 */
export type TrialResults = Pick<ReadonlyMap<number, LineResult>, 'get' | 'has'>;

/**
 * trialResults
 *
 * Args:    given: a trial's `results`, by line
 * Returns: them, each read once, when it is first asked for
 */
export function trialResults(given: unknown): TrialResults {
  const raw = isRecord(given) ? given : {};
  const read = new Map<number, LineResult | undefined>();

  return {
    has: (id) => isRecord(raw[id]),
    get: (id) => {
      if (!read.has(id)) {
        read.set(id, parseResult(raw[id]));
      }

      return read.get(id);
    },
  };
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
  lines: readonly TriedLine[],
  within?: number,
): Promise<TrialResults> {
  const answer = await call('POST', '/v1/variables/trial', {
    lines: lines.map((line) => ({
      ...line,
      input: withPoints(line.input),
      // "Q = A * v" in the field that adds a line gives a name, as in a block
      ...(line.home === undefined ? {} : { block: true }),
      fill: true,
    })),
    ...(within === undefined ? {} : { case: within }),
  });

  return trialResults(isRecord(answer) ? answer['results'] : undefined);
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
 * fetchPageColours
 *
 * Args:    page: a page's id
 * Returns: the colours it paints with, the most used first (GET /v1/pages/:id/colours)
 */
export async function fetchPageColours(page: number): Promise<UsedColour[]> {
  const answer = await call('GET', `/v1/pages/${String(page)}/colours`);
  const colours = isRecord(answer) ? answer['colours'] : undefined;

  if (!Array.isArray(colours)) {
    return [];
  }

  return colours.flatMap((entry) => {
    const rgba =
      isRecord(entry) && typeof entry['rgba'] === 'string' ? parseHex(entry['rgba']) : undefined;
    const row = isRecord(entry) ? entry['row'] : undefined;

    return isRecord(entry) &&
      isInteger(entry['paint']) &&
      isInteger(entry['count']) &&
      rgba !== undefined &&
      (row === 'own' || row === 'fill' || row === 'color')
      ? [{ paint: entry['paint'], row, rgba, count: entry['count'] }]
      : [];
  });
}

/**
 * fetchVariableBricks
 *
 * Args:    id: a variable's; page: the page whose bricks are asked
 * Returns: the ids of the bricks of the page that use it
 */
export async function fetchVariableBricks(id: number, page: number): Promise<number[]> {
  const answer = await call('GET', `/v1/variables/${String(id)}/bricks?page=${String(page)}`);
  const bricks = isRecord(answer) ? answer['bricks'] : undefined;
  return Array.isArray(bricks) ? bricks.filter(isInteger) : [];
}

/**
 * fetchPainted
 *
 * Args:    page: a page's id; colour: one it paints with
 * Returns: the ids of its bricks and arrows that paint with it
 */
export async function fetchPainted(
  page: number,
  colour: Pick<UsedColour, 'paint' | 'row'>,
): Promise<{ bricks: number[]; arrows: number[] }> {
  const answer = await call(
    'GET',
    `/v1/pages/${String(page)}/colours?paint=${String(colour.paint)}&row=${colour.row}`,
  );
  const ids = (value: unknown): number[] => (Array.isArray(value) ? value.filter(isInteger) : []);

  return isRecord(answer)
    ? { bricks: ids(answer['bricks']), arrows: ids(answer['arrows']) }
    : { bricks: [], arrows: [] };
}
