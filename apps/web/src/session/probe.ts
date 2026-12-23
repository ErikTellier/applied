// Where the session recorder listens to the board (docs/specs/session-recorder.md, step S1): empty until a
// recording starts, when recorder.ts, fetched then, fills it. All of the recorder that the first script
// carries: each call from the board is one test of a function that is not there (`probe.lap?.(TEXTS)`).
import type { BoardEngine } from '../board/board-engine.js';

/**
 * The parts of a frame's work, said once each is done: the time since the last one said is that part's.
 * DRAW and START begin (the board's draw, some work outside it), REST is none of those kept apart, END the
 * draw's end.
 */
export const DRAW = 0;
export const START = 1;
export const REST = 2;
export const LAYOUT = 3;
export const UPLOADS = 4;
export const TEXTS = 5;
export const ARROWS = 6;
export const PLOTS = 7;
export const END = 8;

/**
 * WorkerTimes
 *
 * Usage:  a request a worker made for the page: when it asked, had the answer's start, its end, and had read
 *         it (ms since the epoch); its status, 0 for none; the route the server gave.
 */
export interface WorkerTimes {
  asked: number;
  answered: number;
  received: number;
  decoded: number;
  status: number;
  route: string | null;
}

/**
 * Probe
 *
 * Fields: engine: the board shown, recording or not; lap: a part of a frame done; queued: a change to save;
 *         asked: a request given to a worker: the `traceparent` it is to send, and what is told its times
 */
interface Probe {
  engine?: BoardEngine;
  lap?: ((part: number) => void) | undefined;
  queued?: (() => void) | undefined;
  asked?: (() => { trace: string; done: (times?: WorkerTimes) => void }) | undefined;
}

export const probe: Probe = {};
