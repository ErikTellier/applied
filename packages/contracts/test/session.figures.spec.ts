// What a recording says (docs/specs/session-recorder.md, items 9 to 13): the figures of a made-up minute, known
// ahead, its late frames and their causes, a request unfolded, and the timeline reduced to a width.
import {
  byTrace,
  causeWords,
  RECORDER,
  explain,
  lateAfter,
  median,
  ms,
  operations,
  refreshMs,
  sessionFigures,
  slowFrames,
  tasksOf,
  timeline,
  unfold,
} from '../src/session.figures.js';
import { readFrames, readRecording, type Recording, type Span } from '../src/session.recording.js';
import { frameBlock, makeRecording, STARTED } from './session-generator.js';

const span = (name: string, start: number, duration: number, more: Partial<Span> = {}): Span => ({
  trace: 't',
  id: `${name}-${String(start)}`,
  parent: undefined,
  name,
  kind: 1,
  service: 'applied-web',
  start,
  duration,
  attributes: {},
  failed: false,
  ...more,
});
// A recording of given frames and spans
const recorded = (rows: Parameters<typeof frameBlock>[0], spans: Span[] = []): Recording => ({
  ...readRecording({ session: '{"machine":{"rate":60}}' }),
  spans,
  frames: readFrames(frameBlock(rows)).frames,
});

describe('sessionFigures', () => {
  it('gives the known figures of a known minute', () => {
    const figures = sessionFigures(readRecording(makeRecording({ texts: 50 })));

    expect(figures).toMatchObject({ length: 60_000, late: 10, open: 80.5, cost: 12.5 });
    expect(figures.worst).toEqual({ action: 'type', wait: 75.5 });
    expect(figures.interval).toBeCloseTo(16.67, 2);
    expect(figures.p95).toBeCloseTo(16.67, 2);
    expect(figures.drawn).toBe(figures.frames);
  });

  it('gives those of an empty recording', () => {
    expect(sessionFigures(readRecording({}))).toEqual({
      length: 0,
      frames: 0,
      drawn: 0,
      late: 0,
      interval: 0,
      p95: 0,
      open: undefined,
      worst: undefined,
      cost: undefined,
    });
  });
});

describe('lateAfter', () => {
  it('is the lesser of 33 ms and three images of the screen', () => {
    const at = (rate: number): Recording =>
      readRecording({ session: JSON.stringify({ machine: { rate } }) });
    expect(lateAfter(at(60))).toBe(33);
    expect(lateAfter(at(180))).toBeCloseTo(16.67, 2);
  });

  it('takes the usual interval when the machine does not say its rate', () => {
    const { frames } = makeRecording({ seconds: 1 });
    expect(refreshMs(readRecording({ frames }))).toBeCloseTo(16.67, 2);
    expect(refreshMs(readRecording({}))).toBeCloseTo(16.67, 2);
  });
});

describe('slowFrames', () => {
  it('names the cause and what the person was doing, the longest first', () => {
    const slow = slowFrames(readRecording(makeRecording({ texts: 50 })));

    expect(slow).toHaveLength(10);
    expect(slow[0]?.action).toBe('type');
    expect(causeWords(slow[0]?.cause ?? { total: 0, parts: [] })).toBe(
      '75 ms, of which 51 laying out the texts',
    );
  });

  it('says nothing of the person when nothing was asked near it', () => {
    const [frame] = slowFrames(
      recorded([{ at: 5000, interval: 50 }], [span('action move', 1000, 20)]),
    );
    expect(frame).toMatchObject({ action: undefined, cause: { total: 50 } });
  });
});

describe('explain', () => {
  it('gives each instant once, to the innermost, whatever runs at the same time', () => {
    const cause = explain(recorded([]), 0, 100, [
      span('GET /v1/a', 0, 90, { kind: 3 }),
      span('GET /v1/a', 10, 70, { kind: 2, service: 'applied-server' }),
      span('db write', 20, 50, { service: 'applied-server' }),
      span('formulas calculate', 30, 10, { service: 'applied-server' }),
      span('a new step', 90, 5, { service: 'applied-server' }),
      span('GET /v1/b', 200, 9, { kind: 3 }),
    ]);

    expect(Object.fromEntries(cause.parts.map((part) => [part.what, part.ms]))).toEqual({
      'writing in the database': 40,
      'in the server, outside the database': 20,
      'between the page and the server': 20,
      'calculating the formulas': 10,
      'a new step': 5,
      'unaccounted for': 5,
    });
    expect(cause.parts.find((part) => part.ms === 40)?.made).toBe('db write');
  });

  it('shares what no request explains between the frames, the script named and the unknown', () => {
    const task = (attributes: Span['attributes']): Span => span('long task', 0, 60, { attributes });
    const frames = [{ at: 100, interval: 100, work: 30, texts: 20 }];
    const parts = (one: Span): unknown =>
      explain(recorded(frames), 0, 100, [one]).parts.map((part) => [
        part.what,
        Math.round(part.ms),
      ]);

    expect(parts(task({ 'applied.script': 'a.js', 'applied.function': 'run' }))).toEqual([
      ['unaccounted for', 40],
      ['run of a.js', 30],
      ['laying out the texts', 20],
      ["the rest of the board's drawing", 10],
    ]);
    expect(parts(task({}))).toContainEqual(['a script the browser does not name', 30]);
    expect(parts(span('draw', 0, 60))).toContainEqual(['drawing the page', 30]);
    expect(parts(span('decode', 0, 60))).toContainEqual(['decoding the answer', 60]);
  });

  it("names the interface and the browser's own work, inside a long task or beside it", () => {
    const spans = [
      span('long task', 0, 60),
      span('page interface', 10, 30),
      span('page paint', 70, 20),
      span('page paint', 200, 20),
    ];
    const inside = tasksOf(spans)(0, 100);
    expect(inside.map(({ start }) => start).sort((a, b) => a - b)).toEqual([0, 10, 70]);
    const { parts } = explain(recorded([{ at: 100, interval: 100, work: 10 }]), 0, 100, inside);
    expect(parts.map((part) => [part.what, Math.round(part.ms)])).toEqual([
      ['drawing the interface', 30],
      ["the browser's layout and paint", 20],
      ['a script the browser does not name', 20],
      ['unaccounted for', 20],
      ["the rest of the board's drawing", 10],
    ]);
  });

  it('never gives the frames more than there is', () => {
    const { parts } = explain(recorded([{ at: 100, interval: 100, work: 90 }]), 50, 60, []);
    expect(parts).toHaveLength(2);
    expect(parts[0]?.ms).toBeCloseTo(9, 5);
    const still = recorded([{ at: 55, interval: 0, work: 9 }]);
    expect(explain(still, 50, 60, []).parts).toEqual([
      { what: 'unaccounted for', ms: 10, made: undefined },
    ]);
  });
});

describe('causeWords', () => {
  it('names two parts when the first is less than half', () => {
    const part = (what: string, time: number): { what: string; ms: number; made: undefined } => ({
      what,
      ms: time,
      made: undefined,
    });
    expect(causeWords({ total: 30, parts: [part('a', 12), part('b', 10), part('c', 8)] })).toBe(
      '30 ms, of which 12 a and 10 b',
    );
    expect(causeWords({ total: 90, parts: [part(RECORDER, 50), part('a', 30)] })).toBe(
      '90 ms, of which 30 a and 50 the recorder itself',
    );
    expect(causeWords({ total: 4, parts: [] })).toBe('4.0 ms');
    expect([ms(0), ms(9.94), ms(9.96)]).toEqual(['0', '9.9', '10']);
  });
});

describe('operations', () => {
  it('counts each kind in each service, the largest total first', () => {
    const lines = operations(readRecording(makeRecording({ write: 200 })));
    const first = lines.find(({ name }) => name === 'POST /v1/changes');

    expect(first).toMatchObject({ name: 'POST /v1/changes', service: 'applied-web', count: 10 });
    expect(first?.median).toBeCloseTo(210, 3);
    // Ten writes of 206 ms and ten of 6
    expect(lines.find(({ name }) => name === 'db write')).toMatchObject({ count: 20, failed: 0 });
    expect(lines.find(({ name }) => name === 'db write')?.median).toBeCloseTo(106, 3);
    expect(lines.find(({ name }) => name === 'action type')?.worst).toBe(17.5);
    expect(lines.map(({ total }) => total)).toEqual(
      lines.map(({ total }) => total).sort((a, b) => b - a),
    );
  });

  it('gives the percentiles and the failures', () => {
    const spans = [1, 2, 3, 4, 100].map((time, i) => span('x', i, time, { failed: i === 0 }));
    expect(operations(recorded([], spans))).toMatchObject([
      { count: 5, median: 3, worst: 100, total: 110, usual: 3, failed: 1 },
    ]);
    expect(operations(recorded([], spans))[0]?.p95).toBeCloseTo(80.8, 5);
  });
});

describe('unfold', () => {
  it('puts each step under what caused it, with its own time', () => {
    const recording = readRecording(makeRecording({ seconds: 2 }));
    const moved = recording.spans.find(({ name }) => name === 'action move');
    const lines = unfold(byTrace(recording).get(moved?.trace ?? '') ?? []);

    expect(lines.map((line) => [line.depth, line.span.name])).toEqual([
      [0, 'action move'],
      [1, 'POST /v1/changes'],
      [2, 'POST /v1/changes'],
      [3, 'db wait'],
      [3, 'db write'],
    ]);
    expect(lines[1]?.after).toBeCloseTo(25, 3);
    expect(lines[1]?.own).toBeCloseTo(2, 3);
    expect(lines[2]?.own).toBeCloseTo(1, 3);
  });

  it('keeps a step whose parent was cut away, and ends on spans that are their own parents', () => {
    const spans = [
      span('b', 5, 1, { id: 'b', parent: 'gone' }),
      span('a', 0, 10, { id: 'a' }),
      span('a1', 2, 4, { id: 'a1', parent: 'a' }),
      span('a2', 3, 2, { id: 'a2', parent: 'a' }),
      span('loop', 0, 1, { id: 'l', parent: 'l' }),
    ];
    expect(unfold(spans).map(({ span: one, own }) => [one.name, own])).toEqual([
      ['a', 6],
      ['a1', 4],
      ['a2', 2],
      ['b', 1],
    ]);
  });
});

describe('timeline', () => {
  it('keeps the longest in each pixel, so that one late frame in a minute is seen', () => {
    const recording = readRecording(makeRecording({ seconds: 60, texts: 50 }));
    const line = timeline(recording, 600);

    expect(line).toMatchObject({ from: STARTED, to: STARTED + 60_000, step: 100 });
    expect(line.interval[22]).toBeCloseTo(74.67, 1);
    expect(line.work[22]).toBeCloseTo(53, 1);
    expect(line.actions[2]).toBe(80.5);
    expect(line.requests[12]).toBeCloseTo(10, 1);
    expect(line.server[47]).toBeCloseTo(60, 1);
    expect(line.series[0]?.values[10]).toBe(5e7 + 1e5);
    expect(line.series[0]?.values[11]).toBeNaN();
  });

  it('draws a stretch alone', () => {
    const recording = readRecording(makeRecording({ seconds: 60, texts: 50 }));
    const line = timeline(recording, 100, STARTED + 2000, STARTED + 3000);

    expect(line.interval[22]).toBeCloseTo(74.67, 1);
    expect(Math.max(...line.server)).toBe(0);
    expect(timeline(readRecording({}), 10).interval).toHaveLength(10);
  });

  it('reads and reduces an hour within the two seconds the window has', () => {
    const files = makeRecording({ seconds: 3600 });
    const start = performance.now();
    timeline(readRecording(files), 1600);
    expect(performance.now() - start).toBeLessThan(2000);
  });
});

it('median', () => {
  expect([median([]), median([3, 1, 2]), median([1, 2])]).toEqual([0, 2, 1.5]);
});
