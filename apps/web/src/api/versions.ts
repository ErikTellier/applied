// The project's versions (docs/specs/variables-and-prefabs.md, step 6): saved with a name, listed
// with their name, day and size, deleted, gone back to; and one of them looked at, read only, on an
// address of its own. A page opened with `?version=<id>` reads that version: every request it makes
// under /v1 is sent to `/v1/versions/<id>/view/…`, which the server answers from the version's own
// file and where it refuses every write. Requests about the versions themselves (/v1/versions) are
// today's project's, and are left as they are.

/**
 * ProjectVersion
 *
 * Usage:  a version as the server lists it: its id, name, day (made, an ISO date in UTC), size in
 * bytes, and who saved it.
 */
export interface ProjectVersion {
  id: number;
  name: string;
  made: string;
  size: number;
  by: 'person' | 'agent';
}

/** The longest name a version may have, as the server checks it. */
export const MAX_VERSION_NAME = 100;

// The paths that stay today's project's, even in a version's page
const VERSIONS_PATH = '/v1/versions';

/**
 * viewedVersion
 *
 * Args:    search: the page's query (the window's when not given)
 * Returns: the version the page shows, read only, undefined for today's project
 */
export function viewedVersion(search?: string): number | undefined {
  const query = search ?? (typeof window === 'undefined' ? '' : window.location.search);
  const id = Number(new URLSearchParams(query).get('version') ?? NaN);

  return Number.isInteger(id) && id > 0 ? id : undefined;
}

/**
 * apiAddress
 *
 * Args:    path: an address of the API, `/v1/…`; version: the version shown (the page's when not
 *          given)
 * Returns: where to ask it: in a version's page, that version's own address; otherwise the path
 */
export function apiAddress(path: string, version: number | undefined = viewedVersion()): string {
  if (
    version === undefined ||
    !path.startsWith('/v1/') ||
    path === VERSIONS_PATH ||
    path.startsWith(`${VERSIONS_PATH}/`) ||
    path.startsWith(`${VERSIONS_PATH}?`)
  ) {
    return path;
  }

  return `${VERSIONS_PATH}/${String(version)}/view/${path.slice('/v1/'.length)}`;
}

/**
 * readVersionOnly
 *
 * Purpose: in a version's page, every request the page makes by fetch goes to the version's address
 *          (the chunks' workers and the pictures ask through apiAddress themselves): the board's
 *          code stays the same whichever project it shows. Called once, before the page starts
 */
export function readVersionOnly(): void {
  const version = viewedVersion();

  if (version === undefined) {
    return;
  }

  const fetchToday = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
    fetchToday(typeof input === 'string' ? apiAddress(input, version) : input, init);
}

/**
 * VersionRefused
 *
 * Usage:  thrown when the server refused a request about versions: its status and its words.
 */
export class VersionRefused extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'VersionRefused';
  }
}

// A request about versions: its JSON, or a VersionRefused with the server's words
async function ask<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    ...(body === undefined
      ? {}
      : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
  });
  const answer = (await response.json().catch(() => ({}))) as { message?: unknown };

  if (!response.ok) {
    throw new VersionRefused(
      response.status,
      typeof answer.message === 'string' ? answer.message : `${method} ${path} failed`,
    );
  }

  return answer as T;
}

/**
 * fetchVersions
 *
 * Returns: the project's versions, the latest first
 */
export async function fetchVersions(): Promise<ProjectVersion[]> {
  return (await ask<{ versions: ProjectVersion[] }>('GET', VERSIONS_PATH)).versions;
}

/**
 * saveVersion
 *
 * Args:    name: the version's
 * Returns: the version saved, once the copy of the project is made (in the background on the
 *          server: the page goes on meanwhile)
 */
export async function saveVersion(name: string): Promise<ProjectVersion> {
  return ask<ProjectVersion>('POST', VERSIONS_PATH, { name });
}

/**
 * deleteVersion
 *
 * Args:    id: a version's
 * Purpose: its file deleted and it taken off the list
 */
export async function deleteVersion(id: number): Promise<void> {
  await ask('DELETE', `${VERSIONS_PATH}/${String(id)}`);
}

/**
 * goBackTo
 *
 * Args:    id: a version's
 * Returns: the version that holds today's state, saved first; the project is then the version's,
 *          and every open page loads again
 */
export async function goBackTo(id: number): Promise<ProjectVersion> {
  return (await ask<{ saved: ProjectVersion }>('POST', `${VERSIONS_PATH}/${String(id)}/back`))
    .saved;
}

/**
 * versionAddress
 *
 * Args:    id: a version's
 * Returns: the address of its page, read only
 */
export function versionAddress(id: number): string {
  return `/?version=${String(id)}`;
}

/**
 * versionSize
 *
 * Args:    bytes: a version's size
 * Returns: it in words: "820 KB", "12.4 MB"
 */
export function versionSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${String(Math.max(1, Math.round(bytes / 1024)))} KB`;
  }

  const megabytes = bytes / (1024 * 1024);

  return `${megabytes < 100 ? megabytes.toFixed(1) : String(Math.round(megabytes))} MB`;
}

/**
 * versionDay
 *
 * Args:    made: a version's day, ISO; locale: how to write it (English, as the interface is)
 * Returns: its day and time as the reader writes them: "17 Dec 2026, 15:04"
 */
export function versionDay(made: string, locale = 'en-GB'): string {
  const day = new Date(made);

  if (Number.isNaN(day.getTime())) {
    return made;
  }

  return day.toLocaleString(locale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
