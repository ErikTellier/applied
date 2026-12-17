// The remarks' routes (docs/specs/variables-and-prefabs.md, step 7): a page's remarks read in one
// request, a remark or an answer written, put away by "Done", deleted, and carried onto the copies
// of their objects or onto the objects an undo re-created. A route that cannot answer gives
// nothing: the page keeps what it shows and reads them again at the next change of the board.

/**
 * Remark
 *
 * Usage:  a remark as the API gives it: on a brick, an arrow, or a place (x, y in the board's
 *         units), the others null; its text, author ('' for the person), whether an agent wrote it,
 *         its day (ISO), whether it is done, and the remark it answers (null for a remark of its
 *         own).
 */
export interface Remark {
  id: number;
  page: number;
  brick: number | null;
  arrow: number | null;
  x: number | null;
  y: number | null;
  text: string;
  author: string;
  agent: boolean;
  day: string;
  done: boolean;
  answers: number | null;
}

/** What a new remark is on: a brick or an arrow by id, or a place of the board. */
export type RemarkTarget = { brick: number } | { arrow: number } | { x: number; y: number };

const isRemark = (value: unknown): value is Remark =>
  typeof value === 'object' &&
  value !== null &&
  typeof (value as Remark).id === 'number' &&
  typeof (value as Remark).text === 'string';

async function call(url: string, method: string, body?: unknown): Promise<unknown> {
  try {
    const response = await fetch(url, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    return response.ok ? ((await response.json()) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * fetchRemarks
 *
 * Args:    page: the page's id
 * Returns: its remarks, in the order they were written; undefined when the API did not answer
 */
export async function fetchRemarks(page: number): Promise<Remark[] | undefined> {
  const body = await call(`/v1/pages/${String(page)}/remarks`, 'GET');
  const list =
    typeof body === 'object' && body !== null ? (body as { remarks?: unknown }).remarks : undefined;
  return Array.isArray(list) ? list.filter(isRemark) : undefined;
}

/**
 * postRemark
 *
 * Args:    page: the page's id; on: what it is on, or the remark it answers; text
 * Returns: the remark written; undefined when refused or unanswered
 */
export async function postRemark(
  page: number,
  on: RemarkTarget | { answers: number },
  text: string,
): Promise<Remark | undefined> {
  const body = await call(`/v1/pages/${String(page)}/remarks`, 'POST', { ...on, text });
  return isRemark(body) ? body : undefined;
}

/**
 * patchRemark
 *
 * Args:    id: a remark's; change: done (put away or back) or its text
 * Returns: the remark as it is now; undefined when refused or unanswered
 */
export async function patchRemark(
  id: number,
  change: { done?: boolean; text?: string },
): Promise<Remark | undefined> {
  const body = await call(`/v1/remarks/${String(id)}`, 'PATCH', change);
  return isRemark(body) ? body : undefined;
}

/**
 * deleteRemark
 *
 * Args:    id: a remark's
 * Returns: whether it was deleted, with its answers
 */
export async function deleteRemark(id: number): Promise<boolean> {
  return (await call(`/v1/remarks/${String(id)}`, 'DELETE')) !== undefined;
}

/**
 * carryRemarks
 *
 * Args:
 *   - page:   the page the objects `to` are on
 *   - bricks, arrows: pairs [from, to] of ids
 *   - copy:   true: copied onto the copies; false: brought back on the objects an undo re-created
 *
 * Returns: how many remarks were written or brought back (0 when unanswered)
 */
export async function carryRemarks(
  page: number,
  bricks: [number, number][],
  arrows: [number, number][],
  copy: boolean,
): Promise<number> {
  const body = await call('/v1/remarks/carry', 'POST', { page, bricks, arrows, copy });
  const carried =
    typeof body === 'object' && body !== null ? (body as { carried?: unknown }).carried : 0;
  return typeof carried === 'number' ? carried : 0;
}
