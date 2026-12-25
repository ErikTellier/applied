// The API of the find and replace (docs/specs/one-simple-app.md, item 31): what a replacement would change, the
// replacement itself, and a page put back as it was before.
import type { BoardChange } from '@applied/contracts/change';

/**
 * ReplaceAsk
 *
 * Usage:  what is replaced: the words looked for, those in their place, on a page or, with none, on all of them.
 */
export interface ReplaceAsk {
  find: string;
  with: string;
  page?: number;
}

/** A place the words are found in: an object of a page or a cell of a small table, and the first of them with what is around it. */
export interface ReplacePlace {
  page: number;
  kind: 'brick' | 'arrow';
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  times: number;
  before: string;
  found: string;
  with: string;
  after: string;
}

/** What a replacement would change, its first places listed; the locked objects and the texts it leaves. */
export interface ReplacePreview {
  places: ReplacePlace[];
  times: number;
  objects: number;
  /** The places there are to list: an object, or each cell of a small table. */
  listed: number;
  pages: number;
  locked: number;
  kept: number;
}

/** A page changed: its objects, and what puts it back. */
export interface ReplacedPage {
  page: number;
  bricks: number[];
  arrows: number[];
  undo: BoardChange[];
}

async function answered<T>(asked: Promise<Response>): Promise<T> {
  const response = await asked;

  if (!response.ok) {
    throw new Error(`/v1/replace answered ${String(response.status)}`);
  }

  return (await response.json()) as T;
}

const post = <T>(address: string, body: unknown): Promise<T> =>
  answered<T>(
    fetch(address, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );

/**
 * previewReplace
 *
 * Args:    ask: what is replaced; signal: aborts one overtaken by the next key
 * Returns: what it would change, nothing written
 */
export const previewReplace = (ask: ReplaceAsk, signal?: AbortSignal): Promise<ReplacePreview> =>
  answered<ReplacePreview>(
    fetch(
      `/v1/replace?${new URLSearchParams({
        find: ask.find,
        with: ask.with,
        ...(ask.page === undefined ? {} : { page: String(ask.page) }),
      }).toString()}`,
      { ...(signal ? { signal } : {}) },
    ),
  );

/**
 * replaceWords
 *
 * Args:    ask: what is replaced; only: the objects alone it may change, as when it is done again
 * Returns: how many times it did, and each page changed
 */
export const replaceWords = (
  ask: ReplaceAsk,
  only?: { bricks: number[]; arrows: number[] },
): Promise<{ times: number; pages: ReplacedPage[] }> =>
  post('/v1/replace', { ...ask, ...(only && { only }) });

/**
 * putBackWords
 *
 * Args:    changes: a page's `undo`
 * Purpose: the page as it was before; what was deleted or locked since is left as it is
 */
export const putBackWords = (changes: BoardChange[]): Promise<unknown> =>
  post('/v1/replace/undo', { changes });
