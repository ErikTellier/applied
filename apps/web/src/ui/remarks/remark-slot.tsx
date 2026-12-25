// The remarks over the board (docs/specs/one-simple-app.md, items 27 to 29), in the first script: nothing at all while
// the project has none and none is asked for; their code is fetched with the first.
import { useSyncExternalStore, type ReactElement } from 'react';
import type { BoardPlay } from '../../board/board-play.js';
import { remarkAsks } from '../../board/remark-asks.js';
import type { RemarksHost } from '../../board/remark-pins.js';
import { loadedOnce } from '../loaded.js';

const layer = loadedOnce(() => import('./remark-layer.js').then((module) => module.RemarkLayer));

/** What the remarks are drawn from. */
export interface RemarksShown {
  board: RemarksHost;
  play: BoardPlay;
  page: number | undefined;
}

/**
 * RemarkSlot
 *
 * Args:    board: what the engine lends them; play: its Play, which hides them; page: the one shown
 * Returns: the pins in sight and the thread open
 */
export function RemarkSlot(props: RemarksShown): ReactElement | null {
  const { rev, used } = useSyncExternalStore(remarkAsks.subscribe, remarkAsks.get);
  return rev > 0 || used ? <layer.Slot {...props} /> : null;
}
