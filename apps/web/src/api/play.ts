// Play's routes (docs/specs/variables-and-prefabs.md, step 5): the links of the objects and the
// screen each page's Play starts from, read whole (a board has few), an object's links set, a page's
// first screen marked. A read that fails gives nothing to play; a write that fails throws, and the
// page shows the links as they were.
import {
  NO_PLAY,
  type Link,
  type PlayData,
  type PlayEvent,
  type VariantsShown,
} from '../board/play.js';

/**
 * fetchPlay
 *
 * Returns: the links and the starts, NO_PLAY when they cannot be read
 */
export async function fetchPlay(): Promise<PlayData> {
  try {
    const response = await fetch('/v1/play');

    if (!response.ok) {
      return NO_PLAY;
    }

    const body = (await response.json()) as Partial<PlayData>;
    return { links: body.links ?? [], starts: body.starts ?? {} };
  } catch {
    return NO_PLAY;
  }
}

/**
 * fetchVariants
 *
 * Args:    switches: the variants Play switched (PlaySession.switches)
 * Returns: what the page shows with them, nothing written on the board; undefined when it cannot be
 *          read
 */
export async function fetchVariants(switches: string): Promise<VariantsShown | undefined> {
  try {
    const response = await fetch(`/v1/play/variants?switches=${encodeURIComponent(switches)}`);
    return response.ok ? ((await response.json()) as VariantsShown) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * VariantChoice
 *
 * Usage:  a prefab whose variant a link of an object may change: the copy or the original that holds the
 *         object, and its properties with their values and the one shown now.
 */
export interface VariantChoice {
  instance: number;
  prefab: number;
  name: string;
  properties: { name: string; values: string[]; now?: string | null }[];
}

/**
 * fetchChoices
 *
 * Args:    brick: an object's id
 * Returns: the variants a link of it may change, the nearest prefab first; none when they cannot be read
 */
export async function fetchChoices(brick: number): Promise<VariantChoice[]> {
  try {
    const response = await fetch(`/v1/bricks/${String(brick)}/variants`);
    return response.ok ? ((await response.json()) as VariantChoice[]) : [];
  } catch {
    return [];
  }
}

/**
 * putLinks
 *
 * Args:    brick: an object's id; links: its link for each event given, null for none; an event left
 *          out keeps its link
 * Returns: once written; throws with the server's reason when refused
 */
export async function putLinks(
  brick: number,
  links: Partial<Record<PlayEvent, Link | null>>,
): Promise<void> {
  const response = await fetch(`/v1/bricks/${String(brick)}/links`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(links),
  });

  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { message?: string };
    throw new Error(body.message ?? `PUT links answered ${String(response.status)}`);
  }
}

/**
 * putPlayStart
 *
 * Args:    page: a page's id; brick: the frame its Play starts from, null for none
 * Returns: once written; throws when refused
 */
export async function putPlayStart(page: number, brick: number | null): Promise<void> {
  const response = await fetch(`/v1/pages/${String(page)}/play-start`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ brick }),
  });

  if (!response.ok) {
    throw new Error(`PUT play-start answered ${String(response.status)}`);
  }
}
