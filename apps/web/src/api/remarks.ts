// The remarks of the project as the API lists and changes them (docs/specs/one-simple-app.md, items 27 to 29): every
// change answers the list as it leaves it, so that the page draws it without asking again.
import type { Box } from '../board/rotation.js';

/**
 * RemarkText
 *
 * Usage:  a text of a remark's thread: who wrote it ('' for the person, else the agent's name), what it says, its links
 *         as a text holds them, and when.
 */
export interface RemarkText {
  id: number;
  author: string;
  text: string;
  at: string;
}

/**
 * Remark
 *
 * Usage:  a remark: its page with its title, the object it is on (`brick`) with what it is called and its box as saved,
 *         or its place in the board's units; whether it is settled; its thread, the oldest text first.
 */
export interface Remark {
  id: number;
  page: number;
  title: string;
  brick?: number;
  on?: string;
  box?: Box;
  x: number;
  y: number;
  settled: boolean;
  texts: RemarkText[];
}

/** The body of GET /v1/remarks: the revision the description gives, and every remark, the oldest first. */
export interface RemarkList {
  rev: number;
  remarks: Remark[];
}

async function call(address: string, method = 'GET', body?: object): Promise<RemarkList> {
  const response = await fetch(address, {
    method,
    ...(body && {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
  });

  if (!response.ok) {
    throw new Error(`${method} ${address} answered ${String(response.status)}`);
  }

  return (await response.json()) as RemarkList;
}

/** Every remark of the project. */
export const readRemarks = (): Promise<RemarkList> => call('/v1/remarks');

/**
 * hearRemarks
 *
 * Args:    changed: called when the server says that they may have changed
 * Returns: what stops it
 * Purpose: an agent's answer shown at once, not at the next description. One connection, let go while the window is
 *          hidden: a browser opens six to a server, for all its windows
 */
export function hearRemarks(changed: () => void): () => void {
  let news: EventSource | undefined;
  const look = (): void => {
    if (document.hidden) {
      news?.close();
      news = undefined;
    } else if (!news) {
      news = new EventSource('/v1/remarks/news');
      news.onmessage = changed;
    }
  };
  document.addEventListener('visibilitychange', look);
  look();

  return () => {
    document.removeEventListener('visibilitychange', look);
    news?.close();
  };
}

/** A remark pinned on an object of a page, or on a place of it. */
export const pinRemark = (
  page: number,
  on: { brick: number } | { x: number; y: number },
  text: string,
): Promise<RemarkList> => call('/v1/remarks', 'POST', { page, ...on, text });

/** A text at the end of a remark's thread. */
export const answerRemark = (id: number, text: string): Promise<RemarkList> =>
  call(`/v1/remarks/${String(id)}/texts`, 'POST', { text });

/** A remark settled, or open again. */
export const settleRemark = (id: number, settled: boolean): Promise<RemarkList> =>
  call(`/v1/remarks/${String(id)}`, 'PUT', { settled });

/** A text of one's own written again. */
export const editRemarkText = (id: number, text: string): Promise<RemarkList> =>
  call(`/v1/remark-texts/${String(id)}`, 'PUT', { text });

/** A text of one's own deleted, its remark with it when it was its last. */
export const deleteRemarkText = (id: number): Promise<RemarkList> =>
  call(`/v1/remark-texts/${String(id)}`, 'DELETE');
