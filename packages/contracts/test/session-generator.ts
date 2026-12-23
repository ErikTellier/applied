// Recordings made up for the tests (docs/specs/session-recorder.md, "The files of a recording"), in the
// files' own format, their figures known and their faults put in on purpose: a minute of a person who, a
// second each in turn, opens a page, moves a block, types a text, drags a slider, pans and writes a
// formula. The same seed gives the same files.
import { FRAME_COLUMNS, type FrameColumn, type RecordingFiles } from '../src/session.recording.js';

/** When every made-up session starts, ms since the epoch. */
export const STARTED = Date.UTC(2026, 11, 23, 10, 0, 0);
export const SCREEN_MS = 1000 / 60;

/**
 * Making
 *
 * Usage:  what a made-up session is like.
 * Fields: seed; seconds (60 by default); play (its number); wavering (how far an operation's time is from
 *         one play to another, as a share, 0 by default) and shaking (from one time to the next, in a
 *         play); texts (ms added to the texts' layout, a frame each text typed); write (ms added to each write
 *         of a move); slower (what an operation's time is multiplied by, by its name)
 */
export interface Making {
  seed?: number;
  seconds?: number;
  play?: number;
  wavering?: number;
  shaking?: number;
  texts?: number;
  write?: number;
  slower?: Record<string, number>;
}

// Numbers that look drawn by chance (mulberry32), and the same from one run to the next
export function chance(seed: number): () => number {
  let state = seed >>> 0;

  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

// Some operations waver more than others, always the same: half as much as said, up to twice
const unevenness = (name: string): number => ((name.length % 4) + 1) / 2;

type Value = string | number;
interface Made {
  id: string;
  trace: string;
}

const nanos = (at: number): string => String(BigInt(Math.round(at * 1000)) * 1000n);
const valueOf = (value: Value): unknown =>
  typeof value === 'string'
    ? { stringValue: value }
    : Number.isInteger(value)
      ? { intValue: String(value) }
      : { doubleValue: value };

/** A block of frames.bin, from its rows. */
export function frameBlock(
  rows: ({ at: number } & Partial<Record<FrameColumn, number>>)[],
): Uint8Array {
  const bytes = new Uint8Array(8 + rows.length * (8 + 4 * FRAME_COLUMNS.length));
  const view = new DataView(bytes.buffer);
  bytes.set([0x53, 0x52, 0x46, 0x31]);
  view.setUint32(4, rows.length, true);
  rows.forEach((row, i) => {
    view.setFloat64(8 + i * 8, row.at, true);
    FRAME_COLUMNS.forEach((column, c) => {
      view.setFloat32(8 + rows.length * (8 + 4 * c) + i * 4, row[column] ?? 0, true);
    });
  });
  return bytes;
}

/** Blocks of frames.bin, one after the other. */
export function joined(blocks: Uint8Array[]): Uint8Array {
  const bytes = new Uint8Array(blocks.reduce((sum, block) => sum + block.length, 0));
  let offset = 0;

  for (const block of blocks) {
    bytes.set(block, offset);
    offset += block.length;
  }

  return bytes;
}

/**
 * makeRecording
 *
 * Args:    making: what it is like
 * Returns: its four files
 */
export function makeRecording(making: Making = {}): Required<RecordingFiles> {
  const { seed = 1, seconds = 60, play = 1, wavering = 0, shaking = 0 } = making;
  const { texts = 0, write = 0, slower = {} } = making;
  const draw = chance(seed);
  const bell = (): number => Math.sqrt(-2 * Math.log(1 - draw())) * Math.cos(2 * Math.PI * draw());
  const plays = new Map<string, number>();
  // How long an operation takes this time: as usual, as in this play, and as it happens
  const time = (name: string, usual: number): number => {
    const mine = plays.get(name) ?? Math.exp(bell() * wavering * unevenness(name));
    plays.set(name, mine);
    return usual * (slower[name] ?? 1) * mine * Math.exp(bell() * shaking);
  };
  const traces: string[] = [];
  const blocks: Uint8Array[] = [];
  const metrics: string[] = [];
  let ids = seed * 1_000_000;
  let sent: Record<string, unknown[]> = {};
  const hex = (length: number): string => (++ids).toString(16).padStart(length, '0');

  const span = (
    service: 'web' | 'server',
    name: string,
    kind: number,
    start: number,
    duration: number,
    parent?: Made,
    attributes: Record<string, Value> = {},
  ): Made => {
    const made = { id: hex(16), trace: parent?.trace ?? hex(32) };
    (sent[service] ??= []).push({
      traceId: made.trace,
      spanId: made.id,
      ...(parent ? { parentSpanId: parent.id } : {}),
      name,
      kind,
      startTimeUnixNano: nanos(start),
      endTimeUnixNano: nanos(start + duration),
      attributes: Object.entries(attributes).map(([key, value]) => ({
        key,
        value: valueOf(value),
      })),
      status: {},
    });
    return made;
  };

  // A request and what the server did for it; returns how long the page waited for it
  const request = (route: string, at: number, parent: Made, steps: [string, number][]): number => {
    const inside = steps.reduce((sum, [, lasts]) => sum + lasts, 0);
    const whole = inside + 3;
    const client = span('web', route, 3, at, whole, parent, {
      'http.route': String(route.split(' ')[1]),
    });
    const server = span('server', route, 2, at + 1, inside + 1, client);
    let from = at + 1.5;

    for (const [name, lasts] of steps) {
      span('server', name, 1, from, lasts, server);
      from += lasts;
    }

    return whole;
  };

  // The frame that a second holds back, and what it was held by
  const doings: ((at: number) => Partial<Record<FrameColumn, number>>)[] = [
    (at) => {
      const complete = time('open page', 80);
      const opening = span('web', 'open page', 1, at, complete, undefined, {
        'applied.page': 7,
        'applied.page_kind': 'whiteboard',
        'applied.complete_ms': complete + 0.5,
      });
      request('GET /v1/pages/{id}', at + 2, opening, [['db read', time('db read', 8)]]);
      return {};
    },
    (at) => {
      const moved = span('web', 'action move', 1, at, 20, undefined, {
        'applied.kind': 'move',
        'applied.shown_ms': time('action move', 18.5),
      });
      const steps: [string, number][] = [
        ['db wait', time('db wait', 1)],
        ['db write', time('db write', 6) + write],
      ];
      request('POST /v1/changes', at + 25, moved, steps);
      return {};
    },
    (at) => {
      const held = texts > 0 ? texts + 8 : 0;
      const shown = time('action type', 17.5) + held;
      span('web', 'action type', 1, at, 5, undefined, { 'applied.shown_ms': shown });
      return texts > 0
        ? { interval: held + SCREEN_MS, work: texts + 3, texts: texts + 1, layout: 1 }
        : {};
    },
    (at) => {
      const slid = span('web', 'action slider', 1, at, 300, undefined, {
        'applied.shown_ms': time('action slider', 30.5),
      });
      request('POST /v1/variables/trial', at + 3, slid, [
        ['formulas calculate', time('formulas calculate', 5)],
      ]);
      return {};
    },
    (at) => {
      span('web', 'action pan', 1, at, 400, undefined, { 'applied.shown_ms': 16.5 });
      span('server', 'bake chunks', 1, at + 500, time('bake chunks', 60), undefined, {
        'applied.count': 3,
      });
      return {};
    },
    (at) => {
      const typed = span('web', 'action formula', 1, at, 5, undefined, {
        'applied.shown_ms': time('action formula', 24.5),
      });
      request('PUT /v1/variables/{id}', at + 1, typed, [
        ['formulas calculate', time('formulas calculate', 5)],
        ['db write', time('db write', 6)],
      ]);
      return {};
    },
  ];

  let at = STARTED;

  for (let second = 0; second < seconds; second++) {
    const begins = STARTED + second * 1000;
    const held = doings[second % doings.length]?.(begins + 200) ?? {};
    const rows: ({ at: number } & Partial<Record<FrameColumn, number>>)[] = [];
    let holds = held.interval !== undefined;

    while (at < begins + 1000) {
      const now = holds && at >= begins + 200;
      const row = now
        ? held
        : { interval: SCREEN_MS, work: 2, texts: 0.5, uploads: 0.5, layout: 0.25, draws: 12 };
      holds &&= !now;
      at += Number(row.interval);
      rows.push({ at, ...row });
    }

    blocks.push(frameBlock(rows));
    metrics.push(gauge('applied-web', 'applied.page.memory', begins, 5e7 + second * 1e5));
    metrics.push(gauge('applied-server', 'applied.server.memory', begins, 3e7));

    for (const [service, spans] of Object.entries(sent)) {
      traces.push(
        JSON.stringify({
          resourceSpans: [
            {
              resource: { attributes: [serviceName(`applied-${service}`)] },
              scopeSpans: [{ scope: { name: 'applied' }, spans }],
            },
          ],
        }),
      );
    }

    sent = {};
  }

  const session = {
    version: 1,
    id: `made-${String(seed)}`,
    started: new Date(STARTED).toISOString(),
    ended: new Date(STARTED + seconds * 1000).toISOString(),
    stopped: 'person',
    app: { version: '0.4.0', commit: 'abc1234' },
    place: 'browser',
    machine: { cores: 16, memory: 34e9, rate: 60, width: 1280, height: 800, pixel_ratio: 1 },
    pinned: false,
    journey: { name: 'example', play, run: `run-${String(seed)}` },
    cost: 12.5,
  };

  return {
    session: JSON.stringify(session),
    traces: `${traces.join('\n')}\n`,
    metrics: `${metrics.join('\n')}\n`,
    frames: joined(blocks),
  };
}

const serviceName = (name: string): unknown => ({
  key: 'service.name',
  value: { stringValue: name },
});

function gauge(service: string, name: string, at: number, value: number): string {
  return JSON.stringify({
    resourceMetrics: [
      {
        resource: { attributes: [serviceName(service)] },
        scopeMetrics: [
          {
            scope: { name: 'applied' },
            metrics: [
              {
                name,
                unit: 'By',
                gauge: { dataPoints: [{ timeUnixNano: nanos(at), asInt: String(value) }] },
              },
            ],
          },
        ],
      },
    ],
  });
}
