// The spans and the metrics of a recording as OpenTelemetry writes them in JSON (docs/specs/
// session-recorder.md, "The files of a recording"): ids in hexadecimal, 64-bit integers as strings, enums as
// numbers. A span holds kinds, counts, sizes, times and routes, never what the project holds.

/** A span's kind, as OpenTelemetry numbers it. */
const INTERNAL = 1;
export const CLIENT = 3;

/** Milliseconds or another measure (a double), or a count (an integer), or a word of the code's own. */
export type Fact = { ms: number } | { count: number } | { word: string };

/**
 * Span
 *
 * Fields: trace, id, parent: its thread, itself and its cause; start, end: ms by the page's clock; facts: its
 *         attributes, ours under `applied.`; failed: whether it went wrong
 */
export interface Span {
  trace: string;
  id: string;
  parent?: string | undefined;
  name: string;
  kind?: number;
  start: number;
  end: number;
  facts: Record<string, Fact>;
  failed?: boolean;
}

/**
 * newId
 *
 * Args:    bytes: 16 for a thread's, 8 for a span's
 * Returns: an id drawn at random, in hexadecimal
 */
export function newId(bytes: 8 | 16): string {
  let id = '';

  for (const byte of crypto.getRandomValues(new Uint8Array(bytes))) {
    id += byte.toString(16).padStart(2, '0');
  }

  return id;
}

const NS_PER_MS = 1_000_000n;

/**
 * nanos
 *
 * Args:    at: ms since the epoch, with its decimals
 * Returns: ns since the epoch, as a string: past what a number holds, so the ms and their decimals apart
 */
export function nanos(at: number): string {
  const whole = Math.floor(at);

  return String(BigInt(whole) * NS_PER_MS + BigInt(Math.round((at - whole) * 1e6)));
}

const valueOf = (fact: Fact): object =>
  'ms' in fact
    ? { doubleValue: Math.round(fact.ms * 1_000) / 1_000 }
    : 'count' in fact
      ? { intValue: String(Math.round(fact.count)) }
      : { stringValue: fact.word };

const RESOURCE = {
  attributes: [{ key: 'service.name', value: { stringValue: 'applied-web' } }],
};

/**
 * tracesOf
 *
 * Args:    spans; epoch: the page's clock's zero, in ms since the epoch
 * Returns: them as one OTLP request
 */
export function tracesOf(spans: readonly Span[], epoch: number): object {
  return {
    resourceSpans: [
      {
        resource: RESOURCE,
        scopeSpans: [
          {
            scope: { name: 'applied' },
            spans: spans.map((span) => ({
              traceId: span.trace,
              spanId: span.id,
              ...(span.parent === undefined ? {} : { parentSpanId: span.parent }),
              name: span.name,
              kind: span.kind ?? INTERNAL,
              startTimeUnixNano: nanos(epoch + span.start),
              endTimeUnixNano: nanos(epoch + Math.max(span.start, span.end)),
              attributes: Object.entries(span.facts).map(([name, fact]) => ({
                key: name.includes('.') ? name : `applied.${name}`,
                value: valueOf(fact),
              })),
              ...(span.failed === true ? { status: { code: 2 } } : {}),
            })),
          },
        ],
      },
    ],
  };
}

/** A figure at a time: its name, its unit, and its value then. */
export interface Point {
  name: string;
  unit: string;
  at: number;
  value: number;
}

/** The bounds of the frame intervals' histogram, in ms: about the refreshes of the usual screens. */
const BOUNDS = [5, 7, 9, 12, 14, 17, 20, 25, 33, 50, 100, 200, 500, 1_000];

/** The frame intervals of a second, counted by BOUNDS. */
export interface Counted {
  from: number;
  to: number;
  counts: number[];
  sum: number;
  min: number;
  max: number;
}

/**
 * countedOf
 *
 * Args:    from, to: the second; intervals: the frames' of it, in ms
 * Returns: them counted; undefined for none
 */
export function countedOf(
  from: number,
  to: number,
  intervals: Iterable<number>,
): Counted | undefined {
  const counted: Counted = {
    from,
    to,
    counts: Array.from({ length: BOUNDS.length + 1 }, () => 0),
    sum: 0,
    min: Infinity,
    max: 0,
  };

  for (const interval of intervals) {
    const found = BOUNDS.findIndex((bound) => interval <= bound);
    const bucket = found < 0 ? BOUNDS.length : found;
    counted.counts[bucket] = (counted.counts[bucket] ?? 0) + 1;
    counted.sum += interval;
    counted.min = Math.min(counted.min, interval);
    counted.max = Math.max(counted.max, interval);
  }

  return counted.max > 0 ? counted : undefined;
}

// A histogram whose points hold what happened since the point before
const DELTA = 1;

/**
 * metricsOf
 *
 * Args:    points: the figures since the last time; frames: the frame intervals of each second; epoch: as
 *          tracesOf's
 * Returns: them as one OTLP request, a metric a name
 */
export function metricsOf(
  points: readonly Point[],
  frames: readonly Counted[],
  epoch: number,
): object {
  const named = new Map<string, Point[]>();

  for (const point of points) {
    named.set(point.name, [...(named.get(point.name) ?? []), point]);
  }

  const metrics: object[] = [...named].map(([name, some]) => ({
    name,
    unit: some[0]?.unit ?? '1',
    gauge: {
      dataPoints: some.map((point) => ({
        timeUnixNano: nanos(epoch + point.at),
        asInt: String(Math.round(point.value)),
      })),
    },
  }));

  if (frames.length > 0) {
    metrics.push({
      name: 'applied.frame.interval',
      unit: 'ms',
      histogram: {
        aggregationTemporality: DELTA,
        dataPoints: frames.map((one) => ({
          startTimeUnixNano: nanos(epoch + one.from),
          timeUnixNano: nanos(epoch + one.to),
          count: String(one.counts.reduce((sum, count) => sum + count, 0)),
          sum: one.sum,
          min: one.min,
          max: one.max,
          bucketCounts: one.counts.map(String),
          explicitBounds: BOUNDS,
        })),
      },
    });
  }

  return {
    resourceMetrics: [
      { resource: RESOURCE, scopeMetrics: [{ scope: { name: 'applied' }, metrics }] },
    ],
  };
}
