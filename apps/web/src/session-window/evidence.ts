// What stands beside a finding (docs/specs/session-recorder.md, items 11 and 13): a frame cut in its parts beside
// a usual one, a thread's lines with what the recording says of each, what ran at the same time, the others of its
// kind, and, when nothing was slow, what came the nearest to a limit. The findings, their order and their causes
// are the report's (session.report.ts).
import {
  FRAME_PARTS,
  LIMITS,
  UNACCOUNTED,
  explain,
  lateAfter,
  refreshMs,
  waitOf,
  type Cause,
} from '@applied/contracts/session-figures';
import {
  SPAN_KINDS,
  type Frames,
  type Recording,
  type Span,
} from '@applied/contracts/session-recording';
import type { Finding, ThreadLine } from '@applied/contracts/session-report';
import { clock, count, duration, shortRoute, size } from './words.js';

const PART_NAMES = {
  texts: 'Texts',
  uploads: 'Uploads to the GPU',
  layout: 'Layout',
  arrows: 'Arrows',
  plots: 'Plots',
  rest: 'Rest of the drawing',
  outside: 'Outside the drawing',
} as const;
type PartName = keyof typeof PART_NAMES;

/** A part of a frame: its name, what it took, what it usually takes (ms). */
export interface FramePart {
  name: string;
  took: number;
  usual: number;
}

/**
 * frameParts
 *
 * Args:    frames; row: a frame; usual: a usual frame's columns, by their names
 * Returns: its parts, the longest first, their sum its interval
 */
export function frameParts(
  frames: Frames,
  row: number,
  usual: ReadonlyMap<string, number>,
): FramePart[] {
  const cut = (read: (column: 'interval' | 'work' | (typeof FRAME_PARTS)[number]) => number) => {
    const parts = new Map<PartName, number>(FRAME_PARTS.map((part) => [part, read(part)]));
    const told = [...parts.values()].reduce((sum, ms) => sum + ms, 0);
    parts.set('rest', Math.max(0, read('work') - told));
    parts.set('outside', Math.max(0, read('interval') - Math.max(read('work'), told)));
    return parts;
  };
  const took = cut((column) => Number(frames[column][row]));
  const often = cut((column) => usual.get(column) ?? 0);

  return [...took]
    .map(([part, ms]) => ({ name: PART_NAMES[part], took: ms, usual: often.get(part) ?? 0 }))
    .sort((a, b) => b.took - a.took);
}

/** The usual frame's columns, as the report measured them for a finding of late frames. */
export const usualFrame = ({ thread }: Finding): Map<string, number> =>
  new Map(thread.map((line) => [line.name, line.usual]));

/** How many of the screen's images were missed while a frame lasted. */
export const refreshesMissed = (recording: Recording, interval: number): number =>
  Math.max(0, Math.round(interval / refreshMs(recording)) - 1);

/** Where a span ran. */
export type Place = 'Page' | 'Server' | 'Database';

/** Where an operation or a line of a thread ran, by its name and its service. */
export const placeOf = ({ name, service }: { name: string; service: string }): Place =>
  service !== 'applied-server' ? 'Page' : name.startsWith('db ') ? 'Database' : 'Server';

/**
 * TraceLine
 *
 * Usage:  a line of a thread unfolded.
 * Fields: name; place; depth; after (ms from the thread's start, undefined when it is not known: the time
 *         unaccounted for); took; usual (undefined for what has none); note (what the recording says of it);
 *         waits (it is a wait, drawn hollow); main (the cause)
 */
export interface TraceLine {
  name: string;
  place: Place;
  depth: number;
  after: number | undefined;
  took: number;
  usual: number | undefined;
  note: string;
  waits: boolean;
  main: boolean;
}

const numberOf = (span: Span | undefined, name: string): number =>
  Number(span?.attributes[`applied.${name}`] ?? 0);

// What the recording says of a span, in a few words
function noteOf(span: Span | undefined): string {
  if (span === undefined) {
    return '';
  }

  const some = (name: string, one: string, many: string): string => {
    const value = numberOf(span, name);
    return value > 0 ? `${count(value)} ${value === 1 ? one : many}` : '';
  };
  const preview = numberOf(span, 'preview_ms');
  const out = numberOf(span, 'bytes_out');
  const { 'applied.function': fn, 'applied.script': script } = span.attributes;

  return [
    span.failed ? 'failed' : '',
    preview > 0 ? `preview at ${duration(preview)}` : some('objects', 'object', 'objects'),
    some('rows', 'row', 'rows'),
    some('lines', 'line', 'lines'),
    span.name.startsWith('bake ') ? some('count', 'baked', 'baked') : '',
    out > 0 ? size(out) : '',
    typeof script === 'string' ? [fn, script].filter(Boolean).join(' of ') : '',
  ]
    .filter((word) => word !== '')
    .join(', ');
}

// The work of the server's own that ran for a good part of a stretch: what may have slowed it
const TOGETHER = 0.2;

function alongside(recording: Recording, from: number, to: number, trace: string): Span[] {
  return recording.spans.filter(
    (span) =>
      span.service === 'applied-server' &&
      span.parent === undefined &&
      span.trace !== trace &&
      span.kind !== SPAN_KINDS.server &&
      Math.min(to, span.start + span.duration) - Math.max(from, span.start) >
        (to - from) * TOGETHER,
  );
}

// Of a thread's lines, those shorter than this share of the longest are folded, and past this many
const WORTH = 0.02;
const SHOWN = 12;
const TOGETHER_SHOWN = 2;
// As the report words the time of a request that the server did not take
const BETWEEN = 'between the page and the server';

// What a wait for the database is explained by: the longest read or write that held it meanwhile. Several read at once
// and one alone writes, so a write that waited did so behind a write when there is one
function holdOf(thread: readonly ThreadLine[], wait: ThreadLine): ThreadLine | undefined {
  const next = thread.slice(thread.indexOf(wait) + 1).find(({ depth }) => depth <= wait.depth);
  const meanwhile = thread
    .filter(
      ({ name, after, took }) =>
        /^db (read|write)$/u.test(name) &&
        after < wait.after + wait.took &&
        after + took > wait.after,
    )
    .sort((a, b) => b.took - a.took);
  const written = meanwhile.find(({ name }) => name === 'db write');

  return next?.depth === wait.depth && next.name === 'db write' && written ? written : meanwhile[0];
}

/**
 * traceLines
 *
 * Args:
 *   - recording
 *   - finding: a wait, or a request
 *   - all:     every line, however short
 *
 * Returns: the lines of its thread, what ran at the same time and the time unaccounted for after them; how many
 *          are folded; and the whole length to draw them on (ms)
 */
export function traceLines(
  recording: Recording,
  finding: Pick<Finding, 'thread' | 'example' | 'parts'>,
  all = false,
): { lines: TraceLine[]; folded: number; total: number } {
  const { thread, example, parts } = finding;
  const spans = recording.spans.filter((span) => span.trace === example.trace);
  const origin = spans.reduce((first, span) => Math.min(first, span.start), Infinity);
  // The report's lines are the thread's spans: each found again by its name and when it began
  const found = new Map(
    spans.map((span) => [`${span.service} ${span.name} ${String(span.start - origin)}`, span]),
  );
  const longest = thread.reduce((most, line) => Math.max(most, line.took), 0);
  // Each name's lines, the longest first: an opening asks for the same thing seventy times
  const kinds = new Map<string, ThreadLine[]>();

  for (const line of [...thread].sort((a, b) => b.took - a.took)) {
    const kind = `${line.service} ${line.name}`;
    kinds.set(kind, [...(kinds.get(kind) ?? []), line]);
  }

  const heads = [...kinds.values()].flatMap(([head]) => head ?? []);
  const [part] = parts;
  // The cause's line: the longest of that name; of the requests, when the time went between the page and the server
  const main = heads.find(({ name, service }) =>
    part?.what === BETWEEN
      ? service !== 'applied-server' && /^[A-Z]+ \//u.test(name)
      : name === part?.made,
  );
  // What a line is a part of, up to the action: the thread is one whole, from the hand to the database
  const chainOf = (line: ThreadLine): ThreadLine[] => {
    const chain = [line];

    for (let i = thread.indexOf(line) - 1; i >= 0; i--) {
      const above = thread[i];

      if (above && above.depth < Number(chain.at(-1)?.depth)) {
        chain.push(above);
      }
    }

    return chain;
  };
  const hold = main?.name === 'db wait' ? holdOf(thread, main) : undefined;
  const ranked = new Set([main, hold].flatMap((line) => (line ? chainOf(line) : [])));

  for (const line of heads) {
    if (ranked.size < SHOWN && (line.took > longest * WORTH || line.name === 'db wait')) {
      ranked.add(line);
    }
  }

  const kept = all ? thread : thread.filter((line) => ranked.has(line));
  const manyOf = (line: ThreadLine): string => {
    const same = kinds.get(`${line.service} ${line.name}`) ?? [];
    return all || same.length < 2
      ? ''
      : `${same[0] === line ? 'the longest' : 'one'} of ${count(same.length)}`;
  };
  const lines: TraceLine[] = kept.map((line) => ({
    name: line.name,
    place: placeOf(line),
    depth: line.depth,
    after: line.after,
    took: line.took,
    usual: line.usual,
    note: [noteOf(found.get(`${line.service} ${line.name} ${String(line.after)}`)), manyOf(line)]
      .filter((words) => words !== '')
      .join(', '),
    waits: line.name === 'db wait',
    main: line === main,
  }));
  let total = Math.max(1, ...thread.map((line) => line.after + line.took));

  for (const span of Number.isFinite(origin)
    ? alongside(recording, origin, origin + total, example.trace).slice(0, TOGETHER_SHOWN)
    : []) {
    const after = Math.max(0, span.start - origin);
    total = Math.max(total, after + span.duration);
    lines.push({
      name: span.name,
      place: placeOf(span),
      depth: 0,
      after,
      took: span.duration,
      usual: undefined,
      note: 'at the same time',
      waits: false,
      main: false,
    });
  }

  const unknown = parts.find((part) => part.what === UNACCOUNTED);

  if (unknown && unknown.ms > longest * WORTH) {
    lines.push({
      name: UNACCOUNTED,
      place: 'Page',
      depth: 0,
      after: undefined,
      took: unknown.ms,
      usual: undefined,
      note: 'nothing recorded says what',
      waits: false,
      main: part === unknown,
    });
  }

  return { lines, folded: thread.length - kept.length, total };
}

/** Those of a finding's kind: how it is said, how many there are, and the longest. */
export interface Alike {
  title: string;
  longest: { name: string; took: number; mine: boolean }[];
}

const ALIKE_SHOWN = 6;

/**
 * alike
 *
 * Args:    recording; finding: a wait, or a request
 * Returns: the longest of the same kind, this one among them when it is one, to say whether it is usual
 */
export function alike(
  recording: Recording,
  { kind, name, example }: Pick<Finding, 'kind' | 'name' | 'example'>,
): Alike {
  const waited = kind === 'wait';
  const named = waited
    ? (/"([^"]+)"/u.exec(name)?.[1] ?? '').replace(/ \(.*$/u, '')
    : name.replace(/,.*$/u, '');
  const length = (span: Span): number => (waited ? waitOf(span) : span.duration);
  const same = recording.spans
    .filter((span) => span.name === named && span.kind !== SPAN_KINDS.server)
    .sort((a, b) => length(b) - length(a));
  const many = same.length;
  const said = named.startsWith('open page')
    ? 'pages opened'
    : named.startsWith('action ')
      ? `"${named.slice('action '.length)}" actions`
      : `times of ${shortRoute(named)}`;

  return {
    title:
      many <= 1
        ? 'No other of its kind'
        : many <= ALIKE_SHOWN
          ? `The ${String(many)} ${said}`
          : `The ${String(ALIKE_SHOWN)} longest of ${count(many)} ${said}`,
    longest: same.slice(0, many > 1 ? ALIKE_SHOWN : 0).map((span) => ({
      name:
        numberOf(span, 'objects') > 0
          ? `${count(numberOf(span, 'objects'))} object${numberOf(span, 'objects') === 1 ? '' : 's'}`
          : `at ${clock(span.start - recording.info.started, 1)}`,
      took: length(span),
      mine: span.start === example.at && span.trace === example.trace,
    })),
  };
}

/** What came the nearest to a limit: its name, what is known of it, when (ms from the start), and the limit. */
export interface Nearest {
  name: string;
  about: string;
  at: number;
  took: number;
  limit: number;
}

/**
 * nearest
 *
 * Args:    recording
 * Returns: the longest frame, action, opening, request and write, each beside its limit
 * Purpose: a session without anything slow says so, and by how much
 */
export function nearest(recording: Recording): Nearest[] {
  const { frames, spans, info } = recording;
  const found: Nearest[] = [];
  let row = 0;

  for (let i = 1; i < frames.count; i++) {
    row = Number(frames.interval[i]) > Number(frames.interval[row]) ? i : row;
  }

  if (frames.count > 0) {
    const took = Number(frames.interval[row]);
    found.push({
      name: 'A frame, the longest',
      about: '',
      at: Number(frames.at[row]) - info.started,
      took,
      limit: lateAfter(recording),
    });
  }

  const add = (name: string, of: (span: Span) => boolean, limit: number): void => {
    const waited = (span: Span): number =>
      /^(action|open) /u.test(span.name) ? waitOf(span) : span.duration;
    const [longest] = spans.filter(of).sort((a, b) => waited(b) - waited(a));

    if (longest) {
      const note = noteOf(longest);
      const about = /^(action|open|db) /u.test(longest.name)
        ? longest.name.replace(/^(action|open|db) /u, '')
        : shortRoute(longest.name);
      found.push({
        name,
        about: [about, note].filter((word) => word !== '').join(', '),
        at: longest.start - info.started,
        took: waited(longest),
        limit,
      });
    }
  };

  add('An action, until shown', (span) => span.name.startsWith('action '), LIMITS.action);
  add('A page to open', (span) => span.name.startsWith('open '), LIMITS.page);
  add('A request', (span) => span.kind === SPAN_KINDS.client, LIMITS.request);
  add('A write', (span) => span.name === 'db write', LIMITS.request);

  return found;
}

/**
 * frameCause
 *
 * Args:    recording; row: a frame; tasks: the long tasks of a stretch (tasksOf)
 * Returns: what its time went to, as the report says it of the late frame it takes as an example
 */
export function frameCause(
  recording: Recording,
  row: number,
  tasks: (from: number, to: number) => Span[],
): Cause {
  const to = Number(recording.frames.at[row]);
  const from = to - Number(recording.frames.interval[row]);

  return explain(recording, from, to, tasks(from, to));
}
