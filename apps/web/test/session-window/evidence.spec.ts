// The proof of a finding (docs/specs/session-recorder.md, items 11 and 13): a late frame's parts add up to it, a
// request is unfolded down to the database with its cause marked, and a session with nothing slow says what came near.
import { tasksOf } from '@applied/contracts/session-figures';
import { reportOf, type Finding } from '@applied/contracts/session-report';
import {
  alike,
  frameCause,
  frameParts,
  nearest,
  refreshesMissed,
  traceLines,
  usualFrame,
} from '@/session-window/evidence.js';
import { lowerBound } from '@/session-window/lanes.js';
import { recordingOf } from './recording.js';

const recording = recordingOf({ texts: 40, write: 300 });
const { findings } = reportOf([recording]);
const tasks = tasksOf(recording.spans);

function found(of: (finding: Finding) => boolean): Finding {
  const finding = findings.find(of);

  if (!finding) {
    throw new Error(`Not among: ${findings.map(({ name }) => name).join('; ')}`);
  }

  return finding;
}

describe('a late frame', () => {
  const finding = found(({ kind, name }) => kind === 'frames' && name.includes('"type"'));
  const row = lowerBound(recording.frames.at, finding.example.at);

  it('is cut in parts, the fault first, their sum its length', () => {
    const parts = frameParts(recording.frames, row, usualFrame(finding));
    const interval = Number(recording.frames.interval[row]);
    expect(parts[0]).toMatchObject({ name: 'Texts' });
    expect(Number(parts[0]?.took)).toBeGreaterThan(Number(parts[0]?.usual) + 30);
    expect(parts.reduce((sum, { took }) => sum + took, 0)).toBeCloseTo(interval, 0);
    expect(refreshesMissed(recording, interval)).toBeGreaterThan(0);
  });

  it('has the cause the report gives it, and each of its times one', () => {
    expect(frameCause(recording, row, tasks).parts[0]?.what).toBe(finding.parts[0]?.what);

    for (const { at } of finding.times) {
      const one = lowerBound(recording.frames.at, at);
      expect(recording.frames.at[one]).toBe(at);
      expect(frameCause(recording, one, tasks).parts.length).toBeGreaterThan(0);
    }
  });
});

describe('a request', () => {
  const finding = found(({ name }) => name.includes('/changes'));

  it('is unfolded down to the database, its cause marked once', () => {
    const { lines, total } = traceLines(recording, finding);
    const main = lines.filter((line) => line.main);
    expect(main).toHaveLength(1);
    expect(main[0]).toMatchObject({ name: 'db write', place: 'Database' });
    expect(new Set(lines.map(({ place }) => place))).toEqual(
      new Set(['Page', 'Server', 'Database']),
    );
    expect(lines.every(({ after, took }) => (after ?? 0) + took <= total + 1e-6)).toBe(true);
  });

  it('shows what held the database when the cause is the wait for it, each line under what it is a part of', () => {
    const line = (name: string, service: string, depth: number, after: number, took: number) => ({
      name,
      service,
      depth,
      after,
      took,
      usual: 1,
      source: undefined,
    });
    // More requests than are shown, all longer than the read that made them wait
    const thread = [
      line('open board', 'applied-web', 0, 0, 2_000),
      line('GET /v1/board', 'applied-web', 1, 0, 900),
      line('GET /v1/board', 'applied-server', 2, 0, 890),
      line('db read', 'applied-server', 3, 5, 870),
      ...Array.from({ length: 20 }, (_, i) =>
        line(`GET /v1/other${String(i)}`, 'applied-web', 1, 100, 950 + i),
      ),
      line('GET /v1/last', 'applied-web', 1, 100, 940),
      line('GET /v1/last', 'applied-server', 2, 110, 900),
      line('db wait', 'applied-server', 3, 111, 880),
    ];
    const { lines, folded } = traceLines(recording, {
      thread,
      example: { play: 0, trace: 'none', at: 0 },
      parts: [{ what: 'waiting for the database', ms: 880, made: 'db wait' }],
    });
    expect(lines.filter(({ main }) => main).map(({ name }) => name)).toEqual(['db wait']);
    const names = lines.map(({ name, place }) => `${place} ${name}`);
    expect(names.slice(0, 4)).toEqual([
      'Page open board',
      'Page GET /v1/board',
      'Server GET /v1/board',
      'Database db read',
    ]);
    expect(names.slice(-3)).toEqual([
      'Page GET /v1/last',
      'Server GET /v1/last',
      'Database db wait',
    ]);
    expect(folded).toBe(thread.length - lines.length);
  });

  it('shows a write as what a write waited for, not the longer reading that ran beside it', () => {
    const line = (name: string, depth: number, after: number, took: number) => ({
      name,
      service: 'applied-server',
      depth,
      after,
      took,
      usual: 1,
      source: undefined,
    });
    const { lines } = traceLines(recording, {
      thread: [
        line('action type', 0, 0, 1_000),
        line('GET /v1/board', 1, 0, 900),
        line('db read', 2, 0, 890),
        line('POST /v1/blocks', 1, 100, 500),
        line('db write', 2, 100, 490),
        line('POST /v1/variables', 1, 200, 420),
        line('db wait', 2, 200, 390),
        line('db write', 2, 591, 20),
        // Longer than the one that held it, and after it
        line('POST /v1/links', 1, 620, 700),
        line('db write', 2, 620, 690),
      ],
      example: { play: 0, trace: 'none', at: 0 },
      parts: [{ what: 'waiting for the database', ms: 390, made: 'db wait' }],
    });
    expect(lines.some(({ name, after }) => name === 'db write' && after === 100)).toBe(true);
  });

  it('says how many lines are folded, and shows them all when asked', () => {
    const some = traceLines(recording, finding);
    const all = traceLines(recording, finding, true);
    expect(all.folded).toBe(0);
    expect(all.lines.length).toBe(some.lines.length + some.folded);
  });

  it('is shown among its like, the longest first', () => {
    const { longest } = alike(recording, finding);
    expect(longest.some(({ mine }) => mine)).toBe(true);
    expect(longest.every(({ took }, i) => took <= (longest[i - 1]?.took ?? Infinity))).toBe(true);
  });
});

describe('a session with nothing slow', () => {
  it('says what came the nearest to each limit, under it', () => {
    const calm = recordingOf();
    expect(reportOf([calm]).findings).toEqual([]);
    const near = nearest(calm);
    expect(near.length).toBeGreaterThan(2);
    expect(near.every(({ took, limit }) => took <= limit)).toBe(true);
  });

  it('has nothing to say of a recording without anything', () => {
    const none = { ...recordingOf(), spans: [], frames: recordingOf().frames };
    none.frames = { ...none.frames, count: 0 };
    expect(nearest(none)).toEqual([]);
  });
});
