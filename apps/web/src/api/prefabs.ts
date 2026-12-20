// The prefabs' routes (docs/specs/variables-and-prefabs.md, steps 3 and 4): the list Insert shows,
// a prefab made, renamed, given variants or unmade, the bricks a copy is placed from, the links of
// the page's copies, what the inspector shows of a brick, and a copy's actions with what undoes
// them. A route that cannot answer throws: the caller keeps what it shows.
import type { BrickFields } from '@applied/contracts/change';
import type { Link, PlayEvent } from '../board/play.js';

/**
 * Prefab
 *
 * Usage:  a prefab as the list gives it: its name, group, first original, the page it is on, its
 * variants' properties and its originals with their values, its copies' count and its size.
 */
export interface Prefab {
  id: number;
  name: string;
  group: string;
  original: number;
  page: number;
  properties: string[];
  variants: { brick: number; values: string[] }[];
  copies: number;
  width: number;
  height: number;
}

/** The prefabs of the project and their revision. */
export interface PrefabList {
  rev: number;
  prefabs: Prefab[];
}

/**
 * PageParts
 *
 * Usage:  the page's copies' bricks, each [brick, source, root, changed], and its originals' frames,
 * each [brick, prefab].
 */
export interface PageParts {
  rev: number;
  parts: [number, number, number, number][];
  originals: [number, number][];
}

/** A template brick: the original's brick and its fields, its frame named by the original's id. */
export interface TemplateBrick {
  source: number;
  fields: Partial<BrickFields> & { parent?: number };
}

/**
 * PartInfo
 *
 * Usage:  what the inspector shows of a brick: a copy's (its frame, prefab, variant, original, its
 * changes, each brick changed with its fields and what gives each back, its links in Play apart: as
 * they are, and the original's), an original's, or none.
 */
export type PartInfo =
  | {
      role: 'copy';
      brick: number;
      root: number;
      prefab: Prefab | null;
      variant: string[];
      original: number;
      originalPage: number;
      changes: number;
      changed: {
        brick: number;
        fields: string[];
        back: Record<string, Partial<BrickFields>>;
        links?: Partial<Record<PlayEvent, { now: Link | null; back: Link | null }>>;
      }[];
    }
  | { role: 'original'; brick: number; prefab: Prefab | null; variant: string[] }
  | { role: 'none' };

/** What undoes a copy's action: its links, its marks, the original's bricks and their links in Play as
 * they were. */
export interface PrefabUndo {
  parts?: number[][];
  marks?: number[][];
  changes?: unknown[];
  links?: unknown[];
}

// A request's JSON, thrown on an answer that is no success, with the API's message
async function call<T>(url: string, init?: RequestInit): Promise<T> {
  // The JSON header first, any header the call gives over it, whatever form it gives them in
  const headers = new Headers(init?.headers);

  if (!headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(url, { ...init, headers });
  const body: unknown = await response.json().catch(() => ({}));

  if (!response.ok) {
    const message =
      typeof body === 'object' && body !== null && 'message' in body ? String(body.message) : '';
    throw new Error(message || `${url} answered ${String(response.status)}`);
  }

  return body as T;
}

const post = <T>(url: string, body: unknown): Promise<T> =>
  call<T>(url, { method: 'POST', body: JSON.stringify(body) });

/**
 * listPrefabs
 *
 * Returns: the project's prefabs, by group then name
 */
export function listPrefabs(): Promise<PrefabList> {
  return call<PrefabList>('/v1/prefabs');
}

/**
 * makePrefab
 *
 * Args:    bricks: the ids of the selection; name: none for the frame's title
 * Returns: the prefab and its original's frame
 */
export function makePrefab(
  bricks: number[],
  name?: string,
): Promise<{ prefab: number; original: number }> {
  return post('/v1/prefabs', name === undefined ? { bricks } : { bricks, name });
}

/**
 * changePrefab
 *
 * Args:    id: a prefab's; change: its name, group, or its properties with the originals' values
 * Returns: the prefab as it now is
 */
export function changePrefab(
  id: number,
  change: {
    name?: string;
    group?: string;
    properties?: string[];
    values?: Record<string, string[]>;
  },
): Promise<Prefab> {
  return call<Prefab>(`/v1/prefabs/${String(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(change),
  });
}

/**
 * unmakePrefab
 *
 * Args:    id: a prefab's
 * Returns: once it is none, its originals and copies ordinary objects
 */
export async function unmakePrefab(id: number): Promise<void> {
  await call(`/v1/prefabs/${String(id)}`, { method: 'DELETE' });
}

/**
 * fetchTemplate
 *
 * Args:    id: a prefab's; variant: one of its originals, none for its first
 * Returns: the bricks a copy is placed from, the original's frame first
 */
export function fetchTemplate(
  id: number,
  variant?: number,
): Promise<{ original: number; bricks: TemplateBrick[] }> {
  const asked = variant === undefined ? '' : `?variant=${String(variant)}`;
  return call(`/v1/prefabs/${String(id)}/template${asked}`);
}

/**
 * pictureUrl
 *
 * Args:    id: a prefab's; rev: the prefabs' revision
 * Returns: its card's picture's address
 */
export function pictureUrl(id: number, rev: number): string {
  return `/v1/prefabs/${String(id)}/picture/${String(rev)}`;
}

/**
 * addVariant
 *
 * Args:    prefab: its id; from: the original made again
 * Returns: the new variant's original
 */
export function addVariant(prefab: number, from: number): Promise<{ original: number }> {
  return post(`/v1/prefabs/${String(prefab)}/variants`, { from });
}

/**
 * fetchPageParts
 *
 * Args:    page: a page's id
 * Returns: its copies' links and its originals
 */
export function fetchPageParts(page: number): Promise<PageParts> {
  return call<PageParts>(`/v1/pages/${String(page)}/prefabs`);
}

/**
 * fetchPart
 *
 * Args:    brick: a brick's id
 * Returns: what the inspector shows of it
 */
export function fetchPart(brick: number): Promise<PartInfo> {
  return call<PartInfo>(`/v1/bricks/${String(brick)}/prefab`);
}

/**
 * actOnCopy
 *
 * Args:    brick: a brick of a copy; action: detach, push (give my changes to the original) or
 *          variant (with the variant's original)
 * Returns: what undoes it
 */
export function actOnCopy(
  brick: number,
  action: 'detach' | 'push' | 'variant',
  original?: number,
): Promise<PrefabUndo & { original?: number }> {
  return post(
    `/v1/bricks/${String(brick)}/prefab/${action}`,
    original === undefined ? {} : { original },
  );
}

/**
 * restorePrefabs
 *
 * Args:    undo: what an action answered
 * Returns: once it is put back
 */
export async function restorePrefabs(undo: PrefabUndo): Promise<void> {
  await post('/v1/prefabs/restore', undo);
}
