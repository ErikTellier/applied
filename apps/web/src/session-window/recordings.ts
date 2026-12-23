// The recordings the server keeps (docs/specs/session-recorder.md), asked by the Session window: the list, one
// pinned or deleted; and the choices a comparison offers, where the plays of one run are a single one.
import { clock, day } from './words.js';

/**
 * Listed
 *
 * Usage:  a recording as GET /v1/sessions lists it: its session.json, its size, and whether it is under way.
 */
export interface Listed {
  id: string;
  started: string;
  ended?: string;
  stopped?: string;
  app?: { version?: string; commit?: string };
  journey?: { name?: string; play?: number; run?: string };
  pinned?: boolean;
  bytes: number;
  running: boolean;
}

async function ask(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(path, init);

  if (!response.ok) {
    const said = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(said.message ?? 'The server refused.');
  }

  return response.json();
}

const addressOf = (id: string): string => `/v1/sessions/${encodeURIComponent(id)}`;

/** The recordings kept, the latest first. */
export const fetchRecordings = async (): Promise<Listed[]> =>
  ((await ask('/v1/sessions')) as { sessions: Listed[] }).sessions;

/** One kept whatever comes after it, or no longer. */
export const pinRecording = async (id: string, pinned: boolean): Promise<void> => {
  await ask(addressOf(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pinned }),
  });
};

/** One deleted for good. */
export const deleteRecording = async (id: string): Promise<void> => {
  await ask(addressOf(id), { method: 'DELETE' });
};

/** How long a recording is, "12:04"; what became of it when that is not known. */
export function lengthOfListed({ started, ended, running }: Listed): string {
  return running
    ? 'recording now'
    : ended === undefined
      ? 'cut short'
      : clock(Math.max(0, Date.parse(ended) - Date.parse(started)));
}

/** What a recording is of: a play of a journey, or a session of a person's, ''. */
export const journeyOf = ({ journey }: Listed): string =>
  journey?.name === undefined ? '' : `journey ${journey.name}, play ${String(journey.play ?? 1)}`;

/**
 * Side
 *
 * Usage:  what can be put on a side of a comparison.
 * Fields: ids (the plays of a run, or one recording); name; about
 */
export interface Side {
  ids: string[];
  name: string;
  about: string;
}

/**
 * sidesOf
 *
 * Args:    recordings: the latest first
 * Returns: them as sides, the plays of one run together: their differences say what is only noise
 */
export function sidesOf(recordings: readonly Listed[]): Side[] {
  const sides = new Map<string, Listed[]>();

  for (const one of recordings) {
    if (!one.running) {
      const run = one.journey?.run ?? '';
      const key = run === '' ? one.id : `run ${run}`;
      sides.set(key, [...(sides.get(key) ?? []), one]);
    }
  }

  return [...sides.values()].flatMap((plays) => {
    const [first] = plays;

    if (first === undefined) {
      return [];
    }

    const version = first.app?.commit?.slice(0, 8) ?? first.app?.version ?? '';
    const about = plays.length > 1 ? `${String(plays.length)} plays` : lengthOfListed(first);

    return [
      {
        ids: plays.map(({ id }) => id).reverse(),
        name: day(Date.parse(first.started)),
        about: [about, version].filter((word) => word !== '').join(' · '),
      },
    ];
  });
}
