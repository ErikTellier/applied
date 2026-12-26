// What the board asks of the remarks (docs/specs/one-simple-app.md, items 27 to 29), in the first script: the revision
// the description gives, 0 when the project has none; the place just pressed with the remark tool; and the remark a
// search leads to. The pins and their threads (remark-pins.ts, ui/remarks) are fetched with the first of them.

import { keepKeys } from './kept-keys.js';

/** Where a new remark goes: a place of the board, on an object when `key` is given. */
export interface RemarkPlace {
  x: number;
  y: number;
  key?: string | undefined;
}

/** What is asked: a new remark, or one to open. Each asking is an object of its own. */
export type RemarkAsk = { place: RemarkPlace } | { open: number };

interface RemarkAsks {
  rev: number;
  ask: RemarkAsk | undefined;
  /** Whether the remark tool was taken or one asked for: the pins' code is fetched, and they stay. */
  used: boolean;
}

let state: RemarkAsks = { rev: 0, ask: undefined, used: false };
// Gives the keys back to the board, while they wait for the field of a remark
let giveKeys: (() => void) | undefined;
const listeners = new Set<() => void>();

const set = (next: Partial<RemarkAsks>): void => {
  state = { ...state, ...next };
  listeners.forEach((listener) => {
    listener();
  });
};

/** The remarks' revision and what is asked of them, for the page and the pins. */
export const remarkAsks = {
  get: (): RemarkAsks => state,
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  /** The revision a description gives. */
  described: (rev: number): void => {
    if (rev !== state.rev) {
      set({ rev });
    }
  },
  /** The remark tool taken: the code comes before the press, whose field then has the letters typed next. */
  ready: (): void => {
    if (!state.used) {
      set({ used: true });
    }
  },
  /** The press that pins one: the keys pressed from now on are for its field, which Escape gives up. */
  pressed: (): void => {
    giveKeys = keepKeys('.remark-field', remarkAsks.done);
  },
  ask: (ask: RemarkAsk): void => {
    set({ ask, used: true });
  },
  /** What was asked is over: closed, saved, or its page left. Until then pins shown again show it again. */
  done: (): void => {
    giveKeys?.();
    giveKeys = undefined;

    if (state.ask) {
      set({ ask: undefined });
    }
  },
};
