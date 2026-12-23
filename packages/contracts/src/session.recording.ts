// A recording read back (docs/specs/session-recorder.md, "The files of a recording"): the four files
// as the recorder wrote them, made into spans, series and frames that all the rest reads: the
// session's figures (session.figures.ts), its worst points (session.points.ts), two recordings
// compared (session.compare.ts). No file is opened here: the terminal and the Session window each
// bring the contents their own way.
//
// A recording may be cut anywhere, by a crash or because it still runs: a line or a block that is not
// whole is left out and counted, never an error. It may also come from someone else's PC, so
// nothing in it is taken for granted.

/** The version of the files this reads. */
const RECORDING_VERSION = 1;

/** The columns of frames.bin after `at`, in the file's order: ms, but `draws`, a count. */
export const FRAME_COLUMNS = [
  'interval',
  'work',
  'layout',
  'uploads',
  'texts',
  'arrows',
  'plots',
  'draws',
] as const;

export type FrameColumn = (typeof FRAME_COLUMNS)[number];

// A block of frames.bin: its four letters, how many frames, then the columns
const BLOCK_MARK = 'SRF1';
const BLOCK_HEAD_BYTES = 8;
const FRAME_BYTES = 8 + 4 * FRAME_COLUMNS.length;

// OTLP's nanoseconds, in a millisecond
const NANOS_PER_MS = 1e6;

/** OTLP's kinds of span the recorder writes. */
export const SPAN_KINDS = { internal: 1, server: 2, client: 3 } as const;

/**
 * Frames
 *
 * Usage:  every frame of a recording, a column a figure, in time's order.
 * Fields: count; at (when the frame ended, ms since the epoch); interval (its whole length, ms); work
 *         (our time inside that interval, ms); layout, uploads, texts, arrows, plots (parts of the work,
 *         ms); draws (a count)
 */
export type Frames = { count: number; at: Float64Array } & Record<FrameColumn, Float32Array>;

/** An attribute's value, once read. */
export type AttributeValue = string | number | boolean;

/**
 * Span
 *
 * Usage:  one thing that lasted: an action, an opening, a request, a step in the server.
 * Fields: trace, id, parent (hexadecimal; no parent for a root); name; kind (SPAN_KINDS); service
 *         (`applied-web`, `applied-server`); start (ms since the epoch); duration (ms); attributes;
 *         failed (its status is an error)
 */
export interface Span {
  trace: string;
  id: string;
  parent: string | undefined;
  name: string;
  kind: number;
  service: string;
  start: number;
  duration: number;
  attributes: Record<string, AttributeValue>;
  failed: boolean;
}

/**
 * Series
 *
 * Usage:  one metric over time.
 * Fields: name, unit, service; at (ms since the epoch); values (a histogram's is its mean, a point
 *         that counted nothing left out)
 */
export interface Series {
  name: string;
  unit: string;
  service: string;
  at: number[];
  values: number[];
}

/**
 * SessionInfo
 *
 * Usage:  what session.json says, whatever is missing filled from the rest of the recording.
 * Fields: version; id; started, ended (ms since the epoch); stopped (why, '' when it was cut); app
 *         (version, commit); place; machine (as written: cores, memory, rate in Hz…); journey (when it
 *         is a play of one: its name, which play, and what the plays made together share); cost (the
 *         recorder's own time, ms)
 */
export interface SessionInfo {
  version: number;
  id: string;
  started: number;
  ended: number;
  stopped: string;
  app: { version: string; commit: string };
  place: string;
  machine: Record<string, AttributeValue>;
  journey: { name: string; play: number; run: string } | undefined;
  cost: number | undefined;
}

/**
 * RecordingFiles
 *
 * Usage:  the contents of a recording's files, each absent when the file is.
 * Fields: session (session.json), traces (traces.jsonl), metrics (metrics.jsonl), frames (frames.bin)
 */
export interface RecordingFiles {
  session?: string | undefined;
  traces?: string | undefined;
  metrics?: string | undefined;
  frames?: Uint8Array | undefined;
}

/**
 * Recording
 *
 * Usage:  a session, read.
 * Fields: info; spans (by start); series; frames; cut (what was not whole and is left out: lines of
 *         JSON, and blocks of frames; `session` when session.json itself could not be read)
 */
export interface Recording {
  info: SessionInfo;
  spans: Span[];
  series: Series[];
  frames: Frames;
  cut: { lines: number; blocks: number; session: boolean };
}

type Json = Record<string, unknown>;

const object = (value: unknown): Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : {};
const list = (value: unknown): Json[] => (Array.isArray(value) ? value.map(object) : []);
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
// OTLP writes a 64-bit integer as a string, and accepts a number
const number = (value: unknown): number | undefined => {
  const read = typeof value === 'string' && value !== '' ? Number(value) : value;
  return typeof read === 'number' && Number.isFinite(read) ? read : undefined;
};

/**
 * readRecording
 *
 * Args:    files: the contents of the recording's files
 * Returns: the recording, what was not whole left out and counted
 */
export function readRecording(files: RecordingFiles): Recording {
  const traces = readLines(files.traces ?? '');
  const metrics = readLines(files.metrics ?? '');
  const { frames, blocks } = readFrames(files.frames ?? new Uint8Array(0));
  const spans = traces.lines.flatMap(spansOf).sort((a, b) => a.start - b.start);
  const session = parsed(files.session ?? '');

  return {
    info: infoOf(object(session), spans, frames),
    spans,
    series: seriesOf(metrics.lines),
    frames,
    cut: { lines: traces.cut + metrics.cut, blocks, session: session === undefined },
  };
}

function parsed(json: string): unknown {
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * readLines
 *
 * Args:    file: a file of one JSON object a line
 * Returns: its objects, and how many lines were not whole
 */
export function readLines(file: string): { lines: Record<string, unknown>[]; cut: number } {
  const lines: Json[] = [];
  let cut = 0;

  for (const line of file.split('\n')) {
    if (line.trim() !== '') {
      const read = parsed(line);

      if (typeof read === 'object' && read !== null) {
        lines.push(object(read));
      } else {
        cut++;
      }
    }
  }

  return { lines, cut };
}

/**
 * readFrames
 *
 * Args:    bytes: frames.bin
 * Returns: its frames in time's order, and how many blocks were not whole: the reading stops at the
 *          first, as nothing says where the next one begins
 */
export function readFrames(bytes: Uint8Array): { frames: Frames; blocks: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const found: { offset: number; count: number }[] = [];
  let offset = 0;
  let total = 0;

  while (offset + BLOCK_HEAD_BYTES <= bytes.length) {
    const mark = String.fromCharCode(...bytes.subarray(offset, offset + BLOCK_MARK.length));
    const count = view.getUint32(offset + BLOCK_MARK.length, true);
    const end = offset + BLOCK_HEAD_BYTES + count * FRAME_BYTES;

    if (mark !== BLOCK_MARK || end > bytes.length) {
      break;
    }

    found.push({ offset: offset + BLOCK_HEAD_BYTES, count });
    total += count;
    offset = end;
  }

  const frames = emptyFrames(total);
  let row = 0;

  for (const block of found) {
    for (let i = 0; i < block.count; i++) {
      frames.at[row + i] = view.getFloat64(block.offset + i * 8, true);
    }

    FRAME_COLUMNS.forEach((column, c) => {
      const start = block.offset + block.count * (8 + 4 * c);

      for (let i = 0; i < block.count; i++) {
        frames[column][row + i] = view.getFloat32(start + i * 4, true);
      }
    });

    row += block.count;
  }

  return { frames: inOrder(frames), blocks: offset < bytes.length ? 1 : 0 };
}

function emptyFrames(count: number): Frames {
  const column = (): Float32Array => new Float32Array(count);

  return {
    count,
    at: new Float64Array(count),
    interval: column(),
    work: column(),
    layout: column(),
    uploads: column(),
    texts: column(),
    arrows: column(),
    plots: column(),
    draws: column(),
  };
}

// Two sendings may arrive the wrong way round: the frames put back in time's order, when they are not
function inOrder(frames: Frames): Frames {
  const { at, count } = frames;

  if (at.every((time, i) => i === 0 || time >= Number(at[i - 1]))) {
    return frames;
  }

  const order = Array.from({ length: count }, (_, i) => i).sort(
    (a, b) => Number(at[a]) - Number(at[b]),
  );
  const sorted = emptyFrames(count);

  order.forEach((from, to) => {
    sorted.at[to] = Number(at[from]);

    for (const column of FRAME_COLUMNS) {
      sorted[column][to] = Number(frames[column][from]);
    }
  });

  return sorted;
}

function attributesOf(value: unknown): Record<string, AttributeValue> {
  const read: Record<string, AttributeValue> = {};

  for (const { key, value: wrapped } of list(value)) {
    const { stringValue, boolValue, intValue, doubleValue } = object(wrapped);
    const plain =
      typeof stringValue === 'string'
        ? stringValue
        : typeof boolValue === 'boolean'
          ? boolValue
          : undefined;
    const found = plain ?? number(intValue) ?? number(doubleValue);

    if (typeof key === 'string' && found !== undefined) {
      read[key] = found;
    }
  }

  return read;
}

const serviceOf = (resource: unknown): string =>
  String(attributesOf(object(resource)['attributes'])['service.name'] ?? '');

// Two dates in nanoseconds taken apart whole: past 2^53, a number no longer holds them
const lengthMs = (start: string, end: string): number =>
  /^\d+$/.test(start) && /^\d+$/.test(end)
    ? Math.max(0, Number(BigInt(end) - BigInt(start)) / NANOS_PER_MS)
    : 0;

function spansOf(line: Json): Span[] {
  return list(line['resourceSpans']).flatMap((resource) => {
    const service = serviceOf(resource['resource']);
    const spans = list(resource['scopeSpans']).flatMap((scope) => list(scope['spans']));

    return spans.flatMap((span) => {
      const start = number(span['startTimeUnixNano']);
      const id = text(span['spanId']);

      // Without its id or its date, nothing can be said of it
      if (start === undefined || id === '') {
        return [];
      }

      const parent = text(span['parentSpanId']);

      return [
        {
          trace: text(span['traceId']),
          id,
          parent: parent === '' ? undefined : parent,
          name: text(span['name']),
          kind: number(span['kind']) ?? 0,
          service,
          start: start / NANOS_PER_MS,
          duration: lengthMs(String(span['startTimeUnixNano']), String(span['endTimeUnixNano'])),
          attributes: attributesOf(span['attributes']),
          failed: number(object(span['status'])['code']) === 2,
        },
      ];
    });
  });
}

// Every point of the metrics, gathered a metric and a service
function seriesOf(lines: Json[]): Series[] {
  const all = new Map<string, Series>();

  for (const resource of lines.flatMap((line) => list(line['resourceMetrics']))) {
    const service = serviceOf(resource['resource']);
    const metrics = list(resource['scopeMetrics']).flatMap((scope) => list(scope['metrics']));

    for (const metric of metrics) {
      const name = text(metric['name']);
      const key = `${service} ${name}`;
      const unit = text(metric['unit']);
      const series = all.get(key) ?? { name, unit, service, at: [], values: [] };
      const data = object(metric['gauge'] ?? metric['sum'] ?? metric['histogram']);
      all.set(key, series);

      for (const point of list(data['dataPoints'])) {
        const at = number(point['timeUnixNano']);
        const mean = Number(point['sum']) / Number(point['count']);
        const value = number(point['asDouble']) ?? number(point['asInt']) ?? number(mean);

        if (at !== undefined && value !== undefined) {
          series.at.push(at / NANOS_PER_MS);
          series.values.push(value);
        }
      }
    }
  }

  return [...all.values()];
}

function infoOf(session: Json, spans: Span[], frames: Frames): SessionInfo {
  const date = (value: unknown): number | undefined => {
    const read = Date.parse(text(value));
    return Number.isNaN(read) ? undefined : read;
  };
  // Without session.json, or when it was cut, the recording's own ends
  const ends = spans.map((span) => span.start + span.duration);
  const starts = spans.slice(0, 1).map((span) => span.start);

  if (frames.count > 0) {
    starts.push(Number(frames.at[0]) - Number(frames.interval[0]));
    ends.push(Number(frames.at[frames.count - 1]));
  }

  const started = date(session['started']) ?? starts.reduce((a, b) => Math.min(a, b), Infinity);
  const app = object(session['app']);
  const journey = object(session['journey']);
  const machine = Object.entries(object(session['machine'])).filter(
    (entry): entry is [string, AttributeValue] =>
      ['string', 'number', 'boolean'].includes(typeof entry[1]),
  );
  const begun = Number.isFinite(started) ? started : 0;

  return {
    version: number(session['version']) ?? RECORDING_VERSION,
    id: text(session['id']),
    started: begun,
    ended: date(session['ended']) ?? ends.reduce((a, b) => Math.max(a, b), begun),
    stopped: text(session['stopped']),
    app: { version: text(app['version']), commit: text(app['commit']) },
    place: text(session['place']),
    machine: Object.fromEntries(machine),
    journey:
      journey['name'] === undefined
        ? undefined
        : {
            name: text(journey['name']),
            play: number(journey['play']) ?? 1,
            run: text(journey['run']),
          },
    cost: number(session['cost']),
  };
}
