// What a recording says (docs/specs/session-recorder.md, "The Session window"): the figures of the
// session, its late frames with their cause in words, its operations, one line unfolded, and the
// timeline reduced to the pixels there are to draw it. Calculated from a recording already read
// (session.recording.ts), with no I/O and no screen: the terminal and the Session window share it.
import { SPAN_KINDS, type Recording, type Span } from './session.recording.js';

/**
 * LIMITS
 *
 * Usage:  past what a thing is too long, in ms, the same in the terminal and in the Session window.
 * Fields: frame (an interval, or `screens` of the screen's images when that is shorter); action (until the
 *         screen showed it); request; page (until everything is drawn)
 */
export const LIMITS = { frame: 33, screens: 3, action: 100, request: 200, page: 1000 } as const;

// The screen's, when neither the recording's machine nor its frames say it
const DEFAULT_REFRESH_MS = 1000 / 60;

// How long after an action's end a late frame is still said to come from it
const AFTER_ACTION_MS = 500;

// Under this a time is the clock's own roughness
const LEAST_TIME_MS = 0.1;

// The parts of a frame's work, as said in a cause; `work` for what no part says
export const PART_WORDS = {
  layout: 'arranging the frames',
  uploads: 'sending to the graphics card',
  texts: 'laying out the texts',
  arrows: 'routing the arrows',
  plots: 'drawing the plots',
  work: "the rest of the board's drawing",
} as const;
type DrawnPart = keyof typeof PART_WORDS;
export const FRAME_PARTS = ['layout', 'uploads', 'texts', 'arrows', 'plots'] as const;
// What nothing recorded explains: said, never hidden
export const UNACCOUNTED = 'unaccounted for';

/** What the recorder adds to what it records: shown apart, it is not the app's. */
export const RECORDER = 'the recorder itself';

// The steps of a request, as said in a cause
const STEP_WORDS: Record<string, string> = {
  'db wait': 'waiting for the database',
  'db read': 'reading the database',
  'db write': 'writing in the database',
  'formulas calculate': 'calculating the formulas',
  'bake chunks': 'baking the chunks',
  'bake preview': 'baking the preview',
  'bake thumbnails': 'baking the thumbnails',
  'version save': 'saving a version',
  receive: 'receiving the answer',
  decode: 'decoding the answer',
  'recorder start': RECORDER,
  'page interface': 'drawing the interface',
  'page paint': "the browser's layout and paint",
};

/**
 * Cause
 *
 * Usage:  why something took its time.
 * Fields: total (ms); parts (what the time went to, in words, the longest first, their sum the total; `made`:
 *         the span or the column of frames.bin that says it, which session.sources.ts leads to the code from)
 */
export interface Cause {
  total: number;
  parts: { what: string; ms: number; made: string | undefined }[];
}

/**
 * SlowFrame
 *
 * Usage:  a late frame.
 * Fields: at (when it ended, ms since the epoch); interval (ms); action (what the person was doing:
 *         an action's kind, `open page`…, undefined for nothing); cause
 */
export interface SlowFrame {
  at: number;
  interval: number;
  action: string | undefined;
  cause: Cause;
}

/**
 * Operation
 *
 * Usage:  a line of the table of operations: every span of one name, in one service.
 * Fields: name; service; count; median, p95, worst, total (ms); usual (the mean of the middle half, ms:
 *         steadier than the median from a play to another, so it is what two versions are compared on);
 *         unsure (how far `usual` is from the truth by the luck of these few times alone: the variance of its
 *         logarithm, 0 when a single time cannot say); failed (how many)
 */
export interface Operation {
  name: string;
  service: string;
  count: number;
  median: number;
  p95: number;
  worst: number;
  total: number;
  usual: number;
  unsure: number;
  failed: number;
}

/**
 * quantile
 *
 * Args:    sorted: numbers in order; share: 0 to 1
 * Returns: the number below which that share of them is, between two of them when it falls there; 0
 *          for none
 */
export function quantile(sorted: ArrayLike<number>, share: number): number {
  const place = (sorted.length - 1) * share;
  const low = sorted[Math.floor(place)] ?? 0;
  const high = sorted[Math.ceil(place)] ?? 0;
  return low + (high - low) * (place - Math.floor(place));
}

/**
 * median
 *
 * Args:    values: numbers in any order
 * Returns: their median, 0 for none
 */
export const median = (values: ArrayLike<number>): number =>
  quantile(Float64Array.from(values).sort(), 0.5);

// The mean of the middle half of numbers in order: no extreme pulls it, and it wavers less than a median
function middleHalf(sorted: Float64Array): number {
  const aside = Math.floor(sorted.length / 4);
  const kept = sorted.subarray(aside, sorted.length - aside);
  return kept.reduce((sum, value) => sum + value, 0) / kept.length;
}

// The variance of the logarithm of a middle half, from how far apart its times are: that of a mean of as
// many, a little more as the extremes are not used. The quarters say it, which one odd time does not move
const QUARTERS_APART = 1.349;
const MIDDLE_HALF_LOSS = 1.2;

function luck(sorted: Float64Array): number {
  const apart = Math.log(
    Math.max(quantile(sorted, 0.75), LEAST_TIME_MS) /
      Math.max(quantile(sorted, 0.25), LEAST_TIME_MS),
  );
  return (MIDDLE_HALF_LOSS * (apart / QUARTERS_APART) ** 2) / sorted.length;
}

/**
 * refreshMs
 *
 * Args:    recording
 * Returns: the time between two of the screen's images, ms: from the machine's rate, else the usual
 *          interval of its frames
 */
export function refreshMs({ info, frames }: Recording): number {
  const rate = Number(info.machine['rate']);
  return rate > 0 ? 1000 / rate : median(frames.interval) || DEFAULT_REFRESH_MS;
}

/**
 * lateAfter
 *
 * Args:    recording
 * Returns: the interval past which a frame is late, ms
 */
export const lateAfter = (recording: Recording): number =>
  Math.min(LIMITS.frame, LIMITS.screens * refreshMs(recording));

const isAction = (span: Span): boolean => span.name.startsWith('action ');
const isOpening = (span: Span): boolean => span.name.startsWith('open ');

/**
 * waitOf
 *
 * Args:    span: an action or an opening
 * Returns: how long the person waited for it, ms: until the screen showed it, or everything was drawn
 */
export const waitOf = (span: Span): number =>
  Number(span.attributes['applied.shown_ms'] ?? span.attributes['applied.complete_ms']) ||
  span.duration;

/**
 * felt
 *
 * Args:    recording
 * Returns: what the person did and waited for: the actions and the openings, in time's order
 */
export const felt = (recording: Recording): Span[] =>
  recording.spans.filter((span) => isAction(span) || isOpening(span));

/**
 * byTrace
 *
 * Args:    recording
 * Returns: its spans gathered a trace, each in time's order
 */
export function byTrace(recording: Recording): Map<string, Span[]> {
  const traces = new Map<string, Span[]>();

  for (const span of recording.spans) {
    const spans = traces.get(span.trace);

    if (spans) {
      spans.push(span);
    } else {
      traces.set(span.trace, [span]);
    }
  }

  return traces;
}

// What a span's own time is spent on, in words; '' for the page's, which its frames say better
function wordsOf(span: Span): string {
  if (span.kind === SPAN_KINDS.client) {
    return 'between the page and the server';
  }

  if (span.kind === SPAN_KINDS.server) {
    return 'in the server, outside the database';
  }

  return STEP_WORDS[span.name] ?? (span.service === 'applied-server' ? span.name : '');
}

// What holds the page without saying which part of the drawing it is: a long task, an opening's drawing
const isHold = (span: Span): boolean => span.name === 'long task' || span.name === 'draw';

function holderOf(task: Span): string {
  if (task.name === 'draw') {
    return 'drawing the page';
  }

  const { 'applied.function': fn, 'applied.script': built } = task.attributes;
  // The name of a built script changes with its content: without its fingerprint, it is the same from a version
  // to another
  const script = typeof built === 'string' ? built.replace(/-[\w-]{8}(?=\.js$)/u, '') : built;

  if (script === 'recorder.js') {
    return RECORDER;
  }

  const named = [fn, script].filter((part) => part !== undefined && part !== '').map(String);
  return named.length === 0 ? 'a script the browser does not name' : named.join(' of ');
}

/**
 * recorderTime
 *
 * Args:    recording
 * Returns: how long the recorder held the page or an opening, ms, as its spans and the browser's say: more than
 *          its `cost`, which counts the frames and the sendings alone
 */
export const recorderTime = (recording: Recording): number =>
  recording.spans
    .filter((span) => span.name === 'long task' && holderOf(span) === RECORDER)
    .reduce((sum, span) => sum + span.duration, 0);

/**
 * firstAfter
 *
 * Args:    at: times in order; time
 * Returns: the place of the first one after it: a session's frames are too many to be gone through for each action
 */
export function firstAfter(at: Float64Array, time: number): number {
  let low = 0;
  let high = at.length;

  while (low < high) {
    const middle = (low + high) >> 1;

    if (Number(at[middle]) > time) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }

  return low;
}

/**
 * explain
 *
 * Args:
 *   - recording
 *   - from, to: a stretch of time, ms since the epoch
 *   - spans:    what may explain it: a request's trace, the long tasks
 *
 * Returns: what that time went to. Each instant is given once, to the last thing begun that still ran
 *          (the innermost: a write rather than the request around it), so that the parts add up to the
 *          whole even when several ran at once. What no request explains is given to the parts of the
 *          frames drawn meanwhile, then to the script the browser names. The rest is said unaccounted for.
 */
export function explain(recording: Recording, from: number, to: number, spans: Span[]): Cause {
  const total = to - from;
  const parts = new Map<string, Cause['parts'][number]>();
  const add = (what: string, ms: number, made?: string): void => {
    if (ms > 0) {
      parts.set(what, { what, ms: (parts.get(what)?.ms ?? 0) + ms, made });
    }
  };
  const inside = spans.filter((span) => span.start < to && span.start + span.duration > from);
  const holds = new Map<string, { ms: number; made: string }>();
  const edges = [from, to, ...inside.flatMap((span) => [span.start, span.start + span.duration])]
    .filter((edge) => edge >= from && edge <= to)
    .sort((a, b) => a - b);
  let left = 0;

  edges.slice(1).forEach((end, i) => {
    const start = Number(edges[i]);
    const running = inside.filter(
      (span) => span.start <= start && span.start + span.duration >= end && span.start < end,
    );
    const step = running.findLast((span) => wordsOf(span) !== '');

    if (step) {
      const between = step.kind === SPAN_KINDS.client;
      add(wordsOf(step), end - start, between ? undefined : step.name);
      return;
    }

    const hold = running.findLast(isHold);
    left += end - start;

    if (hold) {
      const holder = holderOf(hold);
      holds.set(holder, { ms: (holds.get(holder)?.ms ?? 0) + end - start, made: hold.name });
    }
  });

  const drawn = drawnIn(recording, from, to);
  const work = [...drawn.values()].reduce((sum, ms) => sum + ms, 0);
  const share = work > left ? left / work : 1;

  for (const [column, ms] of drawn) {
    add(PART_WORDS[column], ms * share, column);
  }

  left -= work * share;

  // A long task and an opening's drawing hold the frames' work, already told: they get what is left of it
  for (const [holder, { ms, made }] of holds) {
    const rest = Math.min(left, Math.max(0, ms - work));
    add(holder, rest, made);
    left -= rest;
  }

  add(UNACCOUNTED, left);

  return {
    total,
    parts: [...parts.values()].sort((a, b) => b.ms - a.ms),
  };
}

// The work of the frames of a stretch, by its parts. A frame partly inside counts for that share
function drawnIn({ frames }: Recording, from: number, to: number): Map<DrawnPart, number> {
  const drawn = new Map<DrawnPart, number>();

  for (let i = firstAfter(frames.at, from); i < frames.count; i++) {
    const end = Number(frames.at[i]);
    const interval = Number(frames.interval[i]);
    const start = end - interval;

    if (start >= to) {
      break;
    }

    const share = interval > 0 ? (Math.min(end, to) - Math.max(start, from)) / interval : 0;
    let rest = Number(frames.work[i]);

    for (const part of FRAME_PARTS) {
      const ms = Number(frames[part][i]);
      rest -= ms;
      drawn.set(part, (drawn.get(part) ?? 0) + ms * share);
    }

    drawn.set('work', (drawn.get('work') ?? 0) + Math.max(0, rest) * share);
  }

  return drawn;
}

/**
 * ms
 *
 * Args:    value: milliseconds
 * Returns: it as written in a sentence: a decimal under 10, none above
 */
export const ms = (value: number): string =>
  value.toFixed(Math.abs(value) < 9.95 && value !== 0 ? 1 : 0);

/**
 * causeWords
 *
 * Args:    cause
 * Returns: it as a sentence: "38 ms, of which 29 laying out the texts", a second part said when the first
 *          is less than half of the whole
 */
export function causeWords({ total, parts }: Cause): string {
  // The app's own part leads, even under a longer one of the recorder's: it is the one to correct
  const own = parts.filter((part) => part.what !== RECORDER);
  const recorder = parts.slice(0, 1).filter((part) => part.what === RECORDER);
  const [first] = own;
  const said = [...own.slice(0, first && first.ms < total / 2 ? 2 : 1), ...recorder];
  const words = said.map((part) => `${ms(part.ms)} ${part.what}`).join(' and ');
  return words === '' ? `${ms(total)} ms` : `${ms(total)} ms, of which ${words}`;
}

const nameOfAction = (span: Span): string => span.name.replace(/^action /u, '');

// What the page itself was busy with, whoever asked
const TASKS = new Set(['long task', 'page interface', 'page paint']);

/**
 * isTask
 *
 * Args:    span
 * Returns: whether it says what held the page, and no step of what was asked: `tasksOf` gives it
 */
export const isTask = (span: Span): boolean => TASKS.has(span.name);

/**
 * tasksOf
 *
 * Args:    spans: a recording's
 * Returns: a function that gives what held the page in a stretch of time (ms since the epoch), for `explain`,
 *          without going through all those of the session. The browser runs one long task at a time, the interface
 *          and the paint are inside them or between them.
 */
export function tasksOf(spans: Span[]): (from: number, to: number) => Span[] {
  const tasks = spans
    .filter(isTask)
    .sort((a, b) => a.start + a.duration - (b.start + b.duration) || b.start - a.start);
  const ends = Float64Array.from(tasks, (span) => span.start + span.duration);
  // The earliest start of each and of all those after it: past it, none of them had begun
  const begun = Float64Array.from(tasks, (span) => span.start);

  for (let i = begun.length - 2; i >= 0; i--) {
    begun[i] = Math.min(Number(begun[i]), Number(begun[i + 1]));
  }

  return (from, to) => {
    const inside: Span[] = [];

    for (let i = firstAfter(ends, from); i < tasks.length; i++) {
      const task = tasks[i];

      if (!task || Number(begun[i]) >= to) {
        break;
      }

      if (task.start < to) {
        inside.push(task);
      }
    }

    return inside;
  };
}

/**
 * slowFrames
 *
 * Args:    recording
 * Returns: its late frames, the longest first, each with its cause and what the person was doing
 */
export function slowFrames(recording: Recording): SlowFrame[] {
  const { frames, spans } = recording;
  const limit = lateAfter(recording);
  const tasks = tasksOf(spans);
  const doing = felt(recording);
  const begun = Float64Array.from(doing, (span) => span.start);
  const until = doing.map(
    (span) => span.start + Math.max(span.duration, waitOf(span)) + AFTER_ACTION_MS,
  );
  // The latest end of each and of all those before it: under it, none of them still ran
  const reached = Float64Array.from(until);
  reached.forEach((end, i) => {
    reached[i] = Math.max(end, reached[i - 1] ?? end);
  });
  const slow: SlowFrame[] = [];

  for (let i = 0; i < frames.count; i++) {
    const interval = Number(frames.interval[i]);

    if (interval > limit) {
      const at = Number(frames.at[i]);
      const start = at - interval;
      // The last begun of what still ran, or had just ended
      let last = firstAfter(begun, at) - 1;

      while (last >= 0 && Number(until[last]) <= start && Number(reached[last]) > start) {
        last--;
      }

      const action = Number(until[last]) > start ? doing[last] : undefined;

      slow.push({
        at,
        interval,
        action: action && nameOfAction(action),
        cause: explain(recording, start, at, tasks(start, at)),
      });
    }
  }

  return slow.sort((a, b) => b.interval - a.interval);
}

/**
 * SessionFigures
 *
 * Usage:  what is said at the top of a session.
 * Fields: length (ms); frames, drawn (those with some work), late (counts); interval (median) and
 *         p95 (ms); open (the first opening, until everything is drawn, ms); worst (the longest wait
 *         after an action, and its kind); cost (the recorder's own time, ms)
 */
export interface SessionFigures {
  length: number;
  frames: number;
  drawn: number;
  late: number;
  interval: number;
  p95: number;
  open: number | undefined;
  worst: { action: string; wait: number } | undefined;
  cost: number | undefined;
}

/**
 * sessionFigures
 *
 * Args:    recording
 * Returns: its figures
 */
export function sessionFigures(recording: Recording): SessionFigures {
  const { info, frames, spans } = recording;
  const limit = lateAfter(recording);
  const intervals = frames.interval.slice().sort();
  const opening = spans.find(isOpening);
  const [worst] = spans.filter(isAction).sort((a, b) => waitOf(b) - waitOf(a));

  return {
    length: info.ended - info.started,
    frames: frames.count,
    drawn: frames.work.reduce((count, work) => count + (work > 0 ? 1 : 0), 0),
    late: frames.interval.reduce((count, interval) => count + (interval > limit ? 1 : 0), 0),
    interval: quantile(intervals, 0.5),
    p95: quantile(intervals, 0.95),
    open: opening && waitOf(opening),
    worst: worst && { action: nameOfAction(worst), wait: waitOf(worst) },
    cost: info.cost,
  };
}

/**
 * operations
 *
 * Args:    recording
 * Returns: a line for each kind of span, in each service, the largest total first. An action or an
 *          opening counts for what the person waited.
 */
export function operations(recording: Recording): Operation[] {
  const kinds = new Map<string, { of: Span; times: number[]; failed: number }>();

  for (const span of recording.spans) {
    const key = `${span.service} ${span.name}`;
    const kind = kinds.get(key) ?? { of: span, times: [], failed: 0 };
    kind.times.push(isAction(span) || isOpening(span) ? waitOf(span) : span.duration);
    kind.failed += span.failed ? 1 : 0;
    kinds.set(key, kind);
  }

  return [...kinds.values()]
    .map(({ of, times, failed }) => {
      const sorted = Float64Array.from(times).sort();

      return {
        name: of.name,
        service: of.service,
        count: times.length,
        median: quantile(sorted, 0.5),
        p95: quantile(sorted, 0.95),
        worst: quantile(sorted, 1),
        total: sorted.reduce((sum, time) => sum + time, 0),
        usual: middleHalf(sorted),
        unsure: luck(sorted),
        failed,
      };
    })
    .sort((a, b) => b.total - a.total);
}

/**
 * Unfolded
 *
 * Usage:  a span and what it caused, to be drawn one under the other.
 * Fields: span; after (ms from the root's start); depth (0 for the root); own (its time that none of
 *         those under it covers, ms)
 */
export interface Unfolded {
  span: Span;
  after: number;
  depth: number;
  own: number;
}

/**
 * unfold
 *
 * Args:    spans: a trace's
 * Returns: its lines, each followed by what it caused, in time's order. A span whose parent is not
 *          there (cut away) is a root of its own.
 */
export function unfold(spans: Span[]): Unfolded[] {
  const ids = new Set(spans.map((span) => span.id));
  const under = new Map<string | undefined, Span[]>();
  const lines: Unfolded[] = [];
  const origin = spans.reduce((first, span) => Math.min(first, span.start), Infinity);

  for (const span of spans) {
    const parent = span.parent !== undefined && ids.has(span.parent) ? span.parent : undefined;
    under.set(parent, [...(under.get(parent) ?? []), span]);
  }

  const add = (span: Span, depth: number): void => {
    const children = (under.get(span.id) ?? []).sort((a, b) => a.start - b.start);
    // Asked for once: a span said its own parent, in a file that is not ours, would never end
    under.delete(span.id);
    lines.push({ span, after: span.start - origin, depth, own: ownTime(span, children) });
    children.forEach((child) => {
      add(child, depth + 1);
    });
  };

  (under.get(undefined) ?? [])
    .sort((a, b) => a.start - b.start)
    .forEach((root) => {
      add(root, 0);
    });

  return lines;
}

// A span's time that no child covers; the children are in time's order
function ownTime(span: Span, children: Span[]): number {
  const end = span.start + span.duration;
  let covered = 0;
  let reached = span.start;

  for (const child of children) {
    const from = Math.max(reached, child.start);
    const to = Math.min(end, child.start + child.duration);

    if (to > from) {
      covered += to - from;
      reached = to;
    }
  }

  return span.duration - covered;
}

/**
 * Timeline
 *
 * Usage:  a session, or a stretch of it, reduced to a width: a value a pixel, so that an hour is as
 *         quick to draw as a second.
 * Fields: from, to (ms since the epoch); step (ms a pixel); interval, work (the longest frame that touches
 *         the pixel, ms); actions, requests, server (the longest that runs there, ms: an action's is what
 *         the person waited); series (a metric each: its highest value there, NaN where it says nothing)
 */
export interface Timeline {
  from: number;
  to: number;
  step: number;
  interval: Float32Array;
  work: Float32Array;
  actions: Float32Array;
  requests: Float32Array;
  server: Float32Array;
  series: { name: string; service: string; unit: string; values: Float32Array }[];
}

/**
 * timeline
 *
 * Args:    recording; width: how many pixels; from, to: the stretch, the whole session by default (ms
 *          since the epoch)
 * Returns: what to draw in each pixel. The longest is kept, never a mean: a late frame alone in an hour is
 *          still seen.
 */
export function timeline(
  recording: Recording,
  width: number,
  from: number = recording.info.started,
  to: number = recording.info.ended,
): Timeline {
  const { frames, spans, series } = recording;
  const step = Math.max(to - from, 1) / width;
  const lane = (): Float32Array => new Float32Array(width);
  const lanes = {
    interval: lane(),
    work: lane(),
    actions: lane(),
    requests: lane(),
    server: lane(),
  };
  const raise = (values: Float32Array, start: number, end: number, height: number): void => {
    if (end < from || start > to) {
      return;
    }

    const last = Math.min(width - 1, Math.floor((end - from) / step));

    for (let x = Math.max(0, Math.floor((start - from) / step)); x <= last; x++) {
      // NaN is where nothing was said yet
      values[x] = Number(values[x]) >= height ? Number(values[x]) : height;
    }
  };

  for (let i = firstAfter(frames.at, from); i < frames.count; i++) {
    const at = Number(frames.at[i]);
    const start = at - Number(frames.interval[i]);

    if (start > to) {
      break;
    }

    raise(lanes.interval, start, at, Number(frames.interval[i]));
    raise(lanes.work, start, at, Number(frames.work[i]));
  }

  for (const span of spans) {
    const isFelt = isAction(span) || isOpening(span);
    const lasts = isFelt ? waitOf(span) : span.duration;
    const values = isFelt
      ? lanes.actions
      : span.kind === SPAN_KINDS.client
        ? lanes.requests
        : span.service === 'applied-server'
          ? lanes.server
          : undefined;

    if (values) {
      raise(values, span.start, span.start + lasts, lasts);
    }
  }

  return {
    from,
    to,
    step,
    ...lanes,
    series: series.map(({ name, service, unit, at, values }) => {
      const drawn = lane().fill(NaN);
      at.forEach((time, i) => {
        raise(drawn, time, time, Number(values[i]));
      });
      return { name, service, unit, values: drawn };
    }),
  };
}
