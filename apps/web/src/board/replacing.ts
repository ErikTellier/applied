// A replacement of words done and undone (docs/specs/one-simple-app.md, item 31). The server changes the texts, on pages
// the board has not loaded too; each page changed then has one step in its own history, undone with Ctrl+Z once that
// page is shown, as any change of it. Loaded with the replacement's panel.
import type { BoardChange } from '@applied/contracts/change';
import { putBackWords, replaceWords, type ReplaceAsk, type ReplacedPage } from '../api/replace.js';
import { arrowKeyOf } from './arrows.js';
import type { Undoable } from './history.js';
import { keyOf } from './live-layer.js';

/**
 * ReplaceHost
 *
 * Usage:  what a replacement needs of the board: `saved` waits for the edits made, `sync` reads what the server
 *         wrote; `idOf` an object's id now, by its key (made again by an undo, it has another); `recordOn` a step in a
 *         page's history; `refuse` says a step could not be undone.
 */
export interface ReplaceHost {
  saved: () => Promise<void>;
  sync: () => Promise<void>;
  idOf: (key: string) => number | undefined;
  recordOn: (page: number, step: Undoable) => void;
  refuse: (message: string) => void;
}

/**
 * replaceOn
 *
 * Args:    host: the board; ask: what is replaced
 * Returns: how many times it was; a page changed has one more step in its history
 */
export async function replaceOn(host: ReplaceHost, ask: ReplaceAsk): Promise<number> {
  await host.saved();
  const { times, pages } = await replaceWords(ask);

  for (const page of pages) {
    host.recordOn(page.page, stepOf(host, ask, page));
  }

  await host.sync();
  return times;
}

// A page's step: what puts it back, then the same words replaced again in the same objects
function stepOf(host: ReplaceHost, ask: ReplaceAsk, done: ReplacedPage): Undoable {
  let { undo } = done;
  // One after the other, however fast the keys are pressed
  let last: Promise<void> = Promise.resolve();
  const next = (work: () => Promise<void>): void => {
    last = last
      .then(host.saved)
      .then(work)
      .then(host.sync)
      .catch(() => {
        host.refuse('The words could not be changed: try again');
      });
  };
  const brickNow = (id: number): number => host.idOf(keyOf(id)) ?? id;
  const arrowNow = (id: number): number => host.idOf(arrowKeyOf(id)) ?? id;

  return {
    undo: () => {
      next(async () => {
        await putBackWords(undo.map((change) => nowOf(change, brickNow, arrowNow)));
      });
    },
    redo: () => {
      next(async () => {
        const again = await replaceWords(
          { ...ask, page: done.page },
          { bricks: done.bricks.map(brickNow), arrows: done.arrows.map(arrowNow) },
        );
        undo = again.pages[0]?.undo ?? [];
      });
    },
  };
}

// A change of the server's, on the object as it is known now
function nowOf(
  change: BoardChange,
  brickNow: (id: number) => number,
  arrowNow: (id: number) => number,
): BoardChange {
  if (change.op !== 'update') {
    return change;
  }

  const id = 'kind' in change ? arrowNow(change.id) : brickNow(change.id);

  return { ...change, id };
}
