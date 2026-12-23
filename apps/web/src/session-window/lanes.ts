// The timeline's lanes ready to be drawn (docs/specs/session-recorder.md, item 10): what a stretch of the session
// holds is found by halves and by peaks kept ahead, never by going over it, so that an hour (650 000 frames at
// 180 Hz) is drawn at the screen's rate while it is zoomed and dragged. No canvas here: timeline-paint.ts draws.
import { lateAfter, tasksOf, waitOf } from '@applied/contracts/session-figures';
import { SPAN_KINDS, type Recording, type Span } from '@applied/contracts/session-recording';

// How many values a peak of the level above stands for: a power of two
const STEP_BITS = 4;
const STEP = 1 << STEP_BITS;

/**
 * lowerBound
 *
 * Args:    sorted: numbers in order; value
 * Returns: the first place whose number is not under it; the length for none
 */
export function lowerBound(sorted: Float64Array, value: number): number {
  let low = 0;
  let high = sorted.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if (Number(sorted[middle]) < value) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

/**
 * Peaks
 *
 * Usage:  the highest of any run of a column, in a few steps whatever its length.
 */
export class Peaks {
  private readonly levels: Float32Array[];

  constructor(values: Float32Array) {
    this.levels = [values];
    let below = values;

    while (below.length > STEP) {
      const above = new Float32Array(Math.ceil(below.length / STEP));

      for (let i = 0; i < below.length; i++) {
        const place = i >> STEP_BITS;
        above[place] = Math.max(Number(above[place]), Number(below[i]));
      }

      this.levels.push(above);
      below = above;
    }
  }

  /**
   * most
   *
   * Args:    from, to: a run, its end left out
   * Returns: its highest value, 0 for none
   */
  most(from: number, to: number): number {
    let most = 0;
    let [low, high] = [from, to];

    for (const [i, level] of this.levels.entries()) {
      const top = i === this.levels.length - 1;

      while (low < high && (top || low % STEP !== 0)) {
        most = Math.max(most, Number(level[low++]));
      }

      while (low < high && high % STEP !== 0) {
        most = Math.max(most, Number(level[--high]));
      }

      if (low >= high) {
        break;
      }

      low >>= STEP_BITS;
      high >>= STEP_BITS;
    }

    return most;
  }
}

/**
 * Bars
 *
 * Usage:  the things of a lane that last: actions, requests.
 * Fields: spans (by start); start (ms since the epoch); lasts (ms: an action's is what the person waited);
 *         longest; peaks (of lasts)
 */
export interface Bars {
  spans: Span[];
  start: Float64Array;
  lasts: Float32Array;
  longest: number;
  peaks: Peaks;
}

const isFelt = (span: Span): boolean => /^(action|open) /u.test(span.name);

/** How long a span is drawn: what the person waited for an action or an opening, else all of it. */
export const lengthOf = (span: Span): number => (isFelt(span) ? waitOf(span) : span.duration);

/**
 * barsOf
 *
 * Args:    spans: in time's order
 * Returns: them ready to be drawn
 */
function barsOf(spans: Span[]): Bars {
  const lasts = Float32Array.from(spans, lengthOf);

  return {
    spans,
    start: Float64Array.from(spans, (span) => span.start),
    lasts,
    longest: lasts.reduce((most, value) => Math.max(most, value), 0),
    peaks: new Peaks(lasts),
  };
}

/** The lanes of things that last. */
export type BarLane = 'actions' | 'openings' | 'requests' | 'server';

/** One metric in time's order, bytes. */
export interface Curve {
  at: number[];
  values: number[];
}

/**
 * Lanes
 *
 * Usage:  a session ready to be drawn.
 * Fields: from, to (its ends, ms since the epoch); frames; late (past what a frame is late, ms); lates (the
 *         late frames' rows); calm (the peaks of the other frames' intervals); work (the peaks of the work);
 *         the lanes of bars; database (drawn inside the server's); page, served (memory); tasks (the browser's long
 *         tasks of a stretch, for a frame's cause)
 */
export interface Lanes extends Record<BarLane, Bars> {
  from: number;
  to: number;
  frames: Recording['frames'];
  late: number;
  lates: Int32Array;
  calm: Peaks;
  work: Peaks;
  database: Bars;
  page: Curve;
  served: Curve;
  tasks: ReturnType<typeof tasksOf>;
}

/**
 * lanesOf
 *
 * Args:    recording
 * Returns: its lanes, once for all
 */
export function lanesOf(recording: Recording): Lanes {
  const { info, frames, spans, series } = recording;
  const late = lateAfter(recording);
  const calm = frames.interval.map((interval) => (interval > late ? 0 : interval));
  const lates: number[] = [];
  frames.interval.forEach((interval, i) => {
    if (interval > late) {
      lates.push(i);
    }
  });
  const memory = (name: string): Curve =>
    series.find((one) => one.name === name) ?? { at: [], values: [] };
  const served = (span: Span): boolean => span.service === 'applied-server';
  const last = frames.count > 0 ? Number(frames.at[frames.count - 1]) : 0;

  return {
    from: info.started,
    // A session without an end, or one that says it ended before its last frame
    to: Math.max(info.ended, last, info.started + 1),
    frames,
    late,
    lates: Int32Array.from(lates),
    calm: new Peaks(calm),
    work: new Peaks(frames.work),
    actions: barsOf(spans.filter((span) => span.name.startsWith('action '))),
    openings: barsOf(spans.filter((span) => span.name.startsWith('open '))),
    requests: barsOf(spans.filter((span) => span.kind === SPAN_KINDS.client)),
    server: barsOf(
      spans.filter(
        (span) => served(span) && (span.kind === SPAN_KINDS.server || span.parent === undefined),
      ),
    ),
    database: barsOf(spans.filter((span) => served(span) && span.name.startsWith('db '))),
    page: memory('applied.page.memory'),
    served: memory('applied.server.memory'),
    tasks: tasksOf(spans),
  };
}

/** A stretch of the session, ms since the epoch. */
export interface Stretch {
  from: number;
  to: number;
}

// The least the timeline shows, ms: a few frames
const LEAST_MS = 20;

/**
 * held
 *
 * Args:    asked: a stretch; whole: the session
 * Returns: the stretch, no shorter than a few frames and inside the session
 */
export function held({ from, to }: Stretch, whole: Stretch): Stretch {
  const all = whole.to - whole.from;
  const length = Math.min(all, Math.max(LEAST_MS, to - from));
  // Too short a stretch grows round its middle
  const start = to - from < LEAST_MS ? (from + to - length) / 2 : from;
  const begins = Math.min(whole.to - length, Math.max(whole.from, start));

  return { from: begins, to: begins + length };
}

/** A stretch zoomed: `by` under 1 to see less of it, round `at`, which stays where it is. */
export const zoomed = ({ from, to }: Stretch, by: number, at = (from + to) / 2): Stretch => ({
  from: at - (at - from) * by,
  to: at + (to - at) * by,
});

/**
 * barsIn
 *
 * Args:    bars; stretch
 * Returns: the places of those that may touch it: first, and last left out
 */
export function barsIn({ start, longest }: Bars, { from, to }: Stretch): [number, number] {
  return [lowerBound(start, from - longest), lowerBound(start, to)];
}

/**
 * nearestBar
 *
 * Args:    bars; stretch: what is looked at; at: a moment; reach: how far from it, ms
 * Returns: the bar there, or the nearest within reach, the longest of those as near; undefined for none
 */
export function nearestBar(
  bars: Bars,
  stretch: Stretch,
  at: number,
  reach: number,
): Span | undefined {
  const [first, last] = barsIn(bars, stretch);
  let found: Span | undefined;
  let far = reach;
  let long = 0;

  for (let i = first; i < last; i++) {
    const start = Number(bars.start[i]);
    const lasts = Number(bars.lasts[i]);
    const gap = Math.max(start - at, at - start - lasts, 0);

    if (gap < far || (gap === far && lasts > long)) {
      far = gap;
      long = lasts;
      found = bars.spans[i];
    }
  }

  return found;
}

/**
 * frameAt
 *
 * Args:    lanes; at: a moment; reach: how far a late frame is still meant, ms
 * Returns: the row of the late frame near it, else of the frame shown then; undefined outside the frames
 */
export function frameAt({ frames, lates }: Lanes, at: number, reach: number): number | undefined {
  const row = lowerBound(frames.at, at);
  let found: number | undefined;
  let far = reach;

  // The late ones are few: those round the moment are found among them by halves
  let low = 0;
  let high = lates.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if (Number(lates[middle]) < row) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  for (const place of [low - 1, low]) {
    const late = lates[place];

    if (late !== undefined) {
      const end = Number(frames.at[late]);
      const gap = Math.max(end - Number(frames.interval[late]) - at, at - end, 0);

      if (gap <= far) {
        far = gap;
        found = late;
      }
    }
  }

  return found ?? (row < frames.count ? row : undefined);
}

/**
 * nextLate
 *
 * Args:    lanes; at: a moment; way: 1 for the late frame after it, -1 for the one before
 * Returns: its row, undefined for none
 */
export function nextLate({ frames, lates }: Lanes, at: number, way: 1 | -1): number | undefined {
  const ends = Float64Array.from(lates, (row) => Number(frames.at[row]));
  // Half a millisecond aside: the one looked at is not the next
  const place = way > 0 ? lowerBound(ends, at + 0.5) : lowerBound(ends, at - 0.5) - 1;

  return lates[place];
}
