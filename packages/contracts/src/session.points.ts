// The worst points of a session (docs/specs/session-recorder.md, item 7): what the improvement loop
// takes first. Ranked by one figure in one unit, the time the person LOST, so that a wait, a stutter and
// a slow save can be put in order:
//
// - a late frame: what goes past one image of the screen;
// - a wait after an action: what goes past its limit (LIMITS, session.figures.ts), and a page's opening the
//   same with its own. The late frames inside a wait are taken out of it: no millisecond is counted twice;
// - a request past its limit that went on after the screen had shown the action (a save): what goes past
//   NOTICED_MS, for half, as nobody watches it but the next thing waits for it;
// - the server's own work, and the requests nobody asked for: the same, for a twentieth.
//
// What the recorder itself took of any of them is not counted: it is not the app's.
//
// So a time that was felt comes before the same time that was not, and a long bake after both; yet a save that
// takes a second is not hidden under one stutter of 40 ms. Added up over the session: fifty small stutters
// while dragging cost more than one long wait, which is what a person says too. Over several plays, the
// middle one is kept.
import {
  LIMITS,
  RECORDER,
  byTrace,
  explain,
  felt,
  firstAfter,
  median,
  refreshMs,
  slowFrames,
  tasksOf,
  waitOf,
  type Cause,
  type SlowFrame,
} from './session.figures.js';
import { SPAN_KINDS, type Recording, type Span } from './session.recording.js';

// Under this nobody notices that something is still going on, ms
const NOTICED_MS = 100;
// What a millisecond nobody watches is worth, beside one waited for
const BEHIND_WEIGHT = 1 / 2;
const BACKGROUND_WEIGHT = 1 / 20;

/** What a point is: waited for, seen, or neither. */
export type PointKind = 'wait' | 'frames' | 'behind' | 'background';

/**
 * Point
 *
 * Usage:  one thing to correct.
 * Fields: key (the same from a recording to another); kind; name (in words); count (how many times too long
 *         in a play); of (how many times in all); worst (its longest, ms); usual (what the same thing takes most often, too long or not, ms); lost (the time lost in a play, ms: the middle play's); least, most
 *         (that of the best and of the worst play); cause (of its longest); example (where its longest is:
 *         which recording of those given, its trace, '' for a frame, and when, ms since the epoch); times (every
 *         time it was too long, in all the plays, the longest first; `at` is a frame's end, else its start)
 */
export interface Point {
  key: string;
  kind: PointKind;
  name: string;
  count: number;
  of: number;
  worst: number;
  usual: number;
  lost: number;
  least: number;
  most: number;
  cause: Cause;
  example: { play: number; trace: string; at: number };
  times: { play: number; trace: string; at: number; time: number }[];
}

// One time something was too long
interface Case {
  key: string;
  kind: PointKind;
  name: string;
  time: number;
  lost: number;
  cause: () => Cause;
  trace: string;
  at: number;
}

// What a thing past its limit lost of a time nobody watched
const unseen = (span: Span, time: number): number =>
  span.duration > LIMITS.request ? time - NOTICED_MS : 0;

const ownOf = (cause: Cause): number => cause.parts.find((part) => part.what === RECORDER)?.ms ?? 0;

// When the wait of an action began. A drag is many events, and its wait the longest of theirs: it ended with
// the longest frame of the drag, as far as can be told
function waitStart({ frames }: Recording, span: Span): number {
  const wait = waitOf(span);
  const end = span.start + span.duration;
  let longest = 0;
  let from = span.start;

  if (span.duration > wait) {
    for (let i = firstAfter(frames.at, span.start); i < frames.count; i++) {
      const at = Number(frames.at[i]);
      const interval = Number(frames.interval[i]);

      if (at - interval >= end) {
        break;
      }

      if (interval > longest) {
        longest = interval;
        from = Math.max(span.start, at - wait);
      }
    }
  }

  return from;
}

function casesOf(recording: Recording): Case[] {
  const cases: Case[] = [];
  const refresh = refreshMs(recording);
  const doing = felt(recording);
  const asked = new Set<Span>();
  const traces = byTrace(recording);
  const tasks = tasksOf(recording.spans);
  const slow = slowFrames(recording).sort((a, b) => a.at - b.at);
  const slowAt = Float64Array.from(slow, ({ at }) => at);
  const opens = new Set(
    doing.flatMap((span) => (span.name.startsWith('open ') ? (span.parent ?? []) : [])),
  );
  // What a late frame lost of the person's time, the recorder's part apart
  const stutter = ({ interval, cause }: SlowFrame): number =>
    Math.max(0, interval - refresh - ownOf(cause));
  const because = (span: Span, from: number, to: number) => (): Cause => {
    const spans = (traces.get(span.trace) ?? []).filter((one) => one.name !== 'long task');
    return explain(recording, from, to, [...spans, ...tasks(from, to)]);
  };

  for (const frame of slow) {
    const { at, interval, action, cause } = frame;
    // Never the recorder: another part of the frame is what can be corrected
    const main = cause.parts.find((part) => part.what !== RECORDER);
    const what = String(main?.what);
    // The functions of a built script change of name at each build: they are one point, named by its longest
    const same = main?.made === 'long task' ? 'a script' : what;
    const during = action === undefined ? 'while nothing was asked' : `during "${action}"`;
    cases.push({
      key: `frames ${action ?? '-'} ${same}`,
      kind: 'frames',
      name: `late frames ${during}: ${what}`,
      time: interval,
      lost: stutter(frame),
      cause: () => cause,
      trace: '',
      at,
    });
  }

  for (const span of doing) {
    const family = traces.get(span.trace) ?? [];

    // An action that opened a page is waited for once: its opening says it
    if (opens.has(span.id)) {
      continue;
    }

    const wait = waitOf(span);
    const end = span.start + wait;
    let stuttered = 0;

    for (let i = firstAfter(slowAt, span.start); i < slow.length; i++) {
      const frame = slow[i];

      if (!frame || frame.at - frame.interval >= end) {
        break;
      }

      stuttered += stutter(frame);
    }

    const from = waitStart(recording, span);
    const cause = because(span, from, from + wait)();
    const opened = span.attributes['applied.page_kind'];
    const name = opened === undefined ? span.name : `${span.name} (${String(opened)})`;

    cases.push({
      key: `wait ${name}`,
      kind: 'wait',
      name: `the wait after "${name}"`,
      time: wait,
      lost:
        wait -
        (span.name.startsWith('open ') ? LIMITS.page : LIMITS.action) -
        stuttered -
        ownOf(cause),
      cause: () => cause,
      trace: span.trace,
      at: span.start,
    });

    for (const request of family) {
      if (request.kind === SPAN_KINDS.client && !asked.has(request)) {
        const from = Math.max(request.start, end);
        const to = request.start + request.duration;
        asked.add(request);
        cases.push({
          key: `behind ${request.name}`,
          kind: 'behind',
          name: `${request.name}, after the screen had shown the action`,
          time: Math.max(0, to - from),
          lost: unseen(request, to - from) * BEHIND_WEIGHT,
          cause: because(request, from, Math.max(from, to)),
          trace: request.trace,
          at: request.start,
        });
      }
    }
  }

  // What nobody asked for: the polls of the page, the server's own work
  for (const span of recording.spans) {
    const alone =
      span.kind === SPAN_KINDS.client
        ? !asked.has(span)
        : span.parent === undefined && span.service === 'applied-server';

    if (alone) {
      cases.push({
        key: `background ${span.name}`,
        kind: 'background',
        name: `${span.name}, in the background`,
        time: span.duration,
        lost: unseen(span, span.duration) * BACKGROUND_WEIGHT,
        cause: because(span, span.start, span.start + span.duration),
        trace: span.trace,
        at: span.start,
      });
    }
  }

  return cases;
}

/**
 * worstPoints
 *
 * Args:    plays: the recordings of one journey played several times, or a single recording
 * Returns: its points, the one that loses the most time first
 */
export function worstPoints(plays: Recording[]): Point[] {
  const points = new Map<
    string,
    { cases: (Case & { play: number })[]; lost: number[]; worst: Case; play: number }
  >();

  plays.forEach((recording, play) => {
    for (const one of casesOf(recording)) {
      const point = points.get(one.key) ?? {
        cases: [],
        lost: plays.map(() => 0),
        worst: one,
        play,
      };
      point.cases.push({ ...one, play });
      point.lost[play] = Number(point.lost[play]) + Math.max(0, one.lost);

      // The one that lost the most, not the longest: one the recorder made long is no example
      if (
        one.lost > point.worst.lost ||
        (one.lost === point.worst.lost && one.time > point.worst.time)
      ) {
        point.worst = one;
        point.play = play;
      }

      points.set(one.key, point);
    }
  });

  return [...points]
    .filter(([, { lost }]) => lost.some((time) => time > 0))
    .map(([key, { cases, lost, worst, play }]) => ({
      key,
      kind: worst.kind,
      name: worst.name,
      count: Math.ceil(cases.filter((one) => one.lost > 0).length / plays.length),
      of: Math.ceil(cases.length / plays.length),
      worst: worst.time,
      usual:
        worst.kind === 'frames'
          ? median(plays.map(refreshMs))
          : median(cases.map((one) => one.time)),
      lost: median(lost),
      least: Math.min(...lost),
      most: Math.max(...lost),
      cause: worst.cause(),
      example: { play, trace: worst.trace, at: worst.at },
      times: cases
        .filter((one) => one.lost > 0)
        .map(({ play: which, trace, at, time }) => ({ play: which, trace, at, time }))
        .sort((a, b) => b.time - a.time),
    }))
    .sort((a, b) => b.lost - a.lost || b.most - a.most);
}
