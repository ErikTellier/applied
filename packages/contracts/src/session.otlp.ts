// A recording made ready for OpenTelemetry (docs/specs/session-recorder.md, item 15): its two files are
// already OTLP in JSON, a request a line, so they go as they are. Two things are added here: the frames,
// which are kept in a form of ours, become metrics worth a curve; and what is about to be sent is checked
// against the rules of OTLP's JSON (ids in hexadecimal, 64-bit integers as strings, enums as numbers,
// names in lowerCamelCase), as a collector refuses a whole request for one of them.
import { lateAfter } from './session.figures.js';
import { FRAME_COLUMNS, type FrameColumn, type Recording } from './session.recording.js';

/** One line of a file, or one request sent. */
export type OtlpRequest = Record<string, unknown>;

const SECOND_MS = 1000;
// The parts of a frame that have a curve: all of it but its count
const TIMES = FRAME_COLUMNS.filter((column) => column !== 'draws');
// AGGREGATION_TEMPORALITY_CUMULATIVE: counted since the recording's start, as Prometheus wants it
const CUMULATIVE = 2;
// How many points a request holds: under a megabyte
const POINTS_PER_REQUEST = 2000;

const nanos = (at: number): string => String(BigInt(Math.round(at * 1000)) * 1000n);
const attribute = (key: string, value: string): unknown => ({ key, value: { stringValue: value } });

/**
 * frameMetrics
 *
 * Args:    recording
 * Returns: its frames as OTLP requests of metrics, a point a second:
 *          - `applied.frame.worst` (gauge, ms): the second's longest frame, and the most each part of the
 *            work took in one frame (`applied.part`: interval, work, layout, uploads, texts, arrows, plots);
 *          - `applied.frame.time` (sum, ms): the same added up since the start, whose rate says how busy the
 *            page is, and with what;
 *          - `applied.frame.count` and `applied.frame.late` (sums): all the frames, and the late ones
 */
export function frameMetrics(recording: Recording): OtlpRequest[] {
  const { frames, info } = recording;
  const late = lateAfter(recording);
  const start = nanos(info.started);
  const worst: unknown[] = [];
  const time: unknown[] = [];
  const count: unknown[] = [];
  const lates: unknown[] = [];
  const highest = new Map<FrameColumn, number>();
  const totals = new Map<FrameColumn, number>();
  let lateCount = 0;

  const close = (second: number, seen: number): void => {
    const timeUnixNano = nanos((second + 1) * SECOND_MS);

    for (const column of TIMES) {
      const attributes = [attribute('applied.part', column)];
      const summed = { attributes, startTimeUnixNano: start, timeUnixNano };
      worst.push({ attributes, timeUnixNano, asDouble: highest.get(column) ?? 0 });
      time.push({ ...summed, asDouble: totals.get(column) ?? 0 });
    }

    count.push({ startTimeUnixNano: start, timeUnixNano, asInt: String(seen) });
    lates.push({ startTimeUnixNano: start, timeUnixNano, asInt: String(lateCount) });
    highest.clear();
  };

  for (let i = 0; i < frames.count; i++) {
    const second = Math.floor(Number(frames.at[i]) / SECOND_MS);

    for (const column of TIMES) {
      const value = Number(frames[column][i]);
      highest.set(column, Math.max(highest.get(column) ?? 0, value));
      totals.set(column, (totals.get(column) ?? 0) + value);
    }

    lateCount += Number(frames.interval[i]) > late ? 1 : 0;

    // The last of its second: a second without a frame has no point
    if (i === frames.count - 1 || Math.floor(Number(frames.at[i + 1]) / SECOND_MS) !== second) {
      close(second, i + 1);
    }
  }

  const sum = (dataPoints: unknown[]): unknown => ({
    dataPoints,
    aggregationTemporality: CUMULATIVE,
    isMonotonic: true,
  });
  const metrics = [
    ...cut(worst).map((dataPoints) => ({
      name: 'applied.frame.worst',
      description: 'The longest frame of the second, and the most each part of its work took',
      unit: 'ms',
      gauge: { dataPoints },
    })),
    ...cut(time).map((points) => ({
      name: 'applied.frame.time',
      description: 'The time of the frames since the start, and of each part of their work',
      unit: 'ms',
      sum: sum(points),
    })),
    ...cut(count).map((points) => ({
      name: 'applied.frame.count',
      description: 'The frames since the start',
      unit: '{frame}',
      sum: sum(points),
    })),
    ...cut(lates).map((points) => ({
      name: 'applied.frame.late',
      description: 'The late frames since the start',
      unit: '{frame}',
      sum: sum(points),
    })),
  ];

  return metrics.map((metric) => ({
    resourceMetrics: [
      {
        resource: { attributes: [attribute('service.name', 'applied-web')] },
        scopeMetrics: [{ scope: { name: 'applied.session' }, metrics: [metric] }],
      },
    ],
  }));
}

function cut(points: unknown[]): unknown[][] {
  const pieces: unknown[][] = [];

  for (let from = 0; from < points.length; from += POINTS_PER_REQUEST) {
    pieces.push(points.slice(from, from + POINTS_PER_REQUEST));
  }

  return pieces;
}

/**
 * gathered
 *
 * Args:    lines: requests of one kind; most: how many characters of JSON a request may hold
 * Returns: the same as fewer requests, as large as allowed: a recording has a line every two seconds, and
 *          an hour sent a line at a time would be a request each. A line larger than that goes alone.
 */
export function gathered(lines: OtlpRequest[], most: number): OtlpRequest[] {
  const requests: OtlpRequest[] = [];
  let held: Record<string, unknown[]> = {};
  let size = 0;

  for (const line of lines) {
    const length = JSON.stringify(line).length;

    if (size > 0 && size + length > most) {
      requests.push(held);
      held = {};
      size = 0;
    }

    for (const [name, resources] of Object.entries(line)) {
      held[name] = [
        ...(held[name] ?? []),
        ...(Array.isArray(resources) ? (resources as unknown[]) : []),
      ];
    }

    size += length;
  }

  return size > 0 ? [...requests, held] : requests;
}

// What each name of OTLP's JSON must hold: the fields of the traces and the metrics we write
const DIGITS = /^\d+$/u;
const isNanos = (value: unknown): boolean => typeof value === 'string' && DIGITS.test(value);
const isInt64 = (value: unknown): boolean => typeof value === 'string' && /^-?\d+$/u.test(value);
const isEnum = (value: unknown): boolean => Number.isInteger(value) && Number(value) >= 0;
const isNumber = (value: unknown): boolean => typeof value === 'number' && Number.isFinite(value);
const isId = (length: number) => (value: unknown) =>
  typeof value === 'string' &&
  new RegExp(`^[0-9a-fA-F]{${String(length)}}$`, 'u').test(value) &&
  !/^0+$/u.test(value);

interface Rule {
  says: string;
  holds: (value: unknown) => boolean;
}

const NANOS: Rule = { says: 'nanoseconds as a string', holds: isNanos };
const INT64: Rule = { says: 'a 64-bit integer as a string', holds: isInt64 };
const ENUM: Rule = { says: 'an enum as a number', holds: isEnum };
const DOUBLE: Rule = { says: 'a number', holds: isNumber };
const SPAN_ID: Rule = { says: '16 hexadecimal digits, not all 0', holds: isId(16) };
const INT64_LIST: Rule = {
  says: 'a list of 64-bit integers as strings',
  holds: (value) => Array.isArray(value) && value.every(isInt64),
};

const RULES: Record<string, Rule> = {
  traceId: { says: '32 hexadecimal digits, not all 0', holds: isId(32) },
  spanId: SPAN_ID,
  parentSpanId: { says: SPAN_ID.says, holds: (value) => value === '' || SPAN_ID.holds(value) },
  startTimeUnixNano: NANOS,
  endTimeUnixNano: NANOS,
  timeUnixNano: NANOS,
  observedTimeUnixNano: NANOS,
  intValue: INT64,
  asInt: INT64,
  count: INT64,
  bucketCounts: INT64_LIST,
  asDouble: DOUBLE,
  doubleValue: DOUBLE,
  sum: {
    // A metric that is a sum, or a histogram's sum
    says: 'a number, or a sum',
    holds: (value) => isNumber(value) || (typeof value === 'object' && value !== null),
  },
  explicitBounds: {
    says: 'a list of numbers',
    holds: (value) => Array.isArray(value) && value.every(isNumber),
  },
  kind: ENUM,
  code: ENUM,
  aggregationTemporality: ENUM,
};

// What a span and a point cannot do without
const NEEDED: Record<string, readonly string[]> = {
  spans: ['traceId', 'spanId', 'name', 'startTimeUnixNano', 'endTimeUnixNano'],
  metrics: ['name'],
  dataPoints: ['timeUnixNano'],
  attributes: ['key', 'value'],
};

/**
 * otlpFaults
 *
 * Args:    request: a line of traces.jsonl or of metrics.jsonl
 * Returns: what in it breaks the rules of OTLP's JSON, each with its place; none when it may be sent
 */
export function otlpFaults(request: OtlpRequest): string[] {
  const faults: string[] = [];

  if (!Array.isArray(request['resourceSpans']) && !Array.isArray(request['resourceMetrics'])) {
    faults.push('neither resourceSpans nor resourceMetrics');
  }

  const visit = (value: unknown, place: string, name: string): void => {
    if (Array.isArray(value)) {
      value.forEach((one, i) => {
        const at = `${place}[${String(i)}]`;

        for (const needed of NEEDED[name] ?? []) {
          if (typeof one !== 'object' || one === null || !Object.hasOwn(one as object, needed)) {
            faults.push(`${at}: no ${needed}`);
          }
        }

        visit(one, at, '');
      });
    } else if (typeof value === 'object' && value !== null) {
      for (const [key, held] of Object.entries(value)) {
        const at = place === '' ? key : `${place}.${key}`;
        const rule = Object.hasOwn(RULES, key) ? RULES[key] : undefined;

        if (!/^[a-z][a-zA-Z0-9]*$/u.test(key)) {
          faults.push(`${at}: not in lowerCamelCase`);
        } else if (rule && !rule.holds(held)) {
          faults.push(`${at}: not ${rule.says}`);
        }

        visit(held, at, key);
      }
    }
  };

  visit(request, '', '');
  return faults;
}
