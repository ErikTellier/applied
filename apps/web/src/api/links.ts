// What a link among the words of a text leads to (docs/specs/one-simple-app.md, items 24 and 26): the server says how
// a page, an object or a value is called now, and where it is. The addresses "Copy the link" gives are read here too:
// the page's own (`?page=12`), with the object to open on (`&object=34`).

/** What a link leads to, but for a web address. */
export type LinkedKind = 'page' | 'object' | 'value';

/**
 * LinkTarget
 *
 * Usage:  the body of GET /v1/links/{kind}/{id}: the words a link to it shows, the page to go to and the object to
 *         show there, with its box: itself, or the block that shows a value. No page for a value on none.
 */
export interface LinkTarget {
  text: string;
  page?: number;
  object?: number;
  box?: [number, number, number, number];
}

/** One that is somewhere to go to. */
export type LinkPlace = LinkTarget & { page: number };

/**
 * readTarget
 *
 * Args:    kind, id: what a link leads to
 * Returns: it as it is now; undefined once it is deleted
 */
export async function readTarget(kind: LinkedKind, id: number): Promise<LinkTarget | undefined> {
  const response = await fetch(`/v1/links/${kind}/${String(id)}`);

  if (response.status === 404) {
    return undefined;
  }

  if (!response.ok) {
    throw new Error(`GET /v1/links answered ${String(response.status)}`);
  }

  const answer = (await response.json()) as Omit<LinkTarget, 'page'> & { page: number | null };
  const { page, ...target } = answer;
  return page === null ? target : { ...target, page };
}

/**
 * objectAddress
 *
 * Args:    page: the address of the page it is on; id: an object's
 * Returns: the address that opens the page on it, whole
 */
export function objectAddress(page: string, id: number): string {
  const url = new URL(page, window.location.href);
  url.searchParams.set('object', String(id));
  return url.href;
}

/**
 * linkedBy
 *
 * Args:    address: a web address; here: the window's
 * Returns: the page or the object of this project it is the link of; undefined for any other
 */
export function linkedBy(
  address: string,
  here = window.location.href,
): { kind: LinkedKind; id: number } | undefined {
  const url = new URL(address);
  const number = (name: string): number => Number(url.searchParams.get(name) ?? Number.NaN);
  const own = url.origin === new URL(here).origin && url.pathname === new URL(here).pathname;

  if (!own || !(number('page') > 0)) {
    return undefined;
  }

  return number('object') > 0
    ? { kind: 'object', id: number('object') }
    : { kind: 'page', id: number('page') };
}
