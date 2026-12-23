// The worst points (docs/specs/session-recorder.md, item 7 and acceptance criterion 1): slownesses put in on
// purpose come first with their cause, in the order a person feels them.
import { causeWords } from '../src/session.figures.js';
import { worstPoints, type Point } from '../src/session.points.js';
import { readFrames, readRecording, type Recording, type Span } from '../src/session.recording.js';
import { frameBlock, makeRecording, type Making } from './session-generator.js';

const pointsOf = (making: Making): Point[] => worstPoints([readRecording(makeRecording(making))]);
const said = (point: Point | undefined): string =>
  point ? `${point.name} | ${causeWords(point.cause)}` : 'none';

const span = (name: string, start: number, duration: number, more: Partial<Span> = {}): Span => ({
  trace: name,
  id: name,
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
const recorded = (spans: Span[], rows: Parameters<typeof frameBlock>[0] = []): Recording => ({
  ...readRecording({ session: '{"machine":{"rate":60}}' }),
  spans,
  frames: readFrames(frameBlock(rows)).frames,
});

describe('worstPoints', () => {
  it('finds nothing in a session where nothing is too long', () => {
    expect(pointsOf({})).toEqual([]);
  });

  it('puts 50 ms in the layout of the texts first, with its cause', () => {
    const [first, second] = pointsOf({ texts: 50, slower: { 'bake chunks': 10 } });

    expect(said(first)).toBe(
      'late frames during "type": laying out the texts | 75 ms, of which 51 laying out the texts',
    );
    expect(first).toMatchObject({ kind: 'frames', count: 10, of: 10, example: { play: 0 } });
    // Ten bakes of 600 ms, that nobody waits for, come after ten stutters
    expect(said(second)).toBe(
      'bake chunks, in the background | 600 ms, of which 600 baking the chunks',
    );
  });

  it('puts 200 ms in a write first, with its cause', () => {
    const [first] = pointsOf({ write: 200, slower: { 'bake chunks': 10 } });

    expect(said(first)).toBe(
      'POST /v1/changes, after the screen had shown the action | 210 ms, of which 206 writing in the database',
    );
    expect(first?.example.trace).toMatch(/^[0-9a-f]{32}$/u);
  });

  it('puts both before all the rest, what was felt first', () => {
    const points = pointsOf({ texts: 50, write: 200, wavering: 0.05, shaking: 0.2 });
    expect(points.slice(0, 2).map(({ kind }) => kind)).toEqual(['frames', 'behind']);
  });

  it('counts no millisecond twice: a wait is less by the late frames in it', () => {
    const action = span('action click', 1000, 10, { attributes: { 'applied.shown_ms': 300 } });
    const late = [{ at: 1250, interval: 150 + 1000 / 60, work: 150, layout: 150 }];
    const [first, second] = worstPoints([recorded([action], late)]);

    expect(first).toMatchObject({
      kind: 'frames',
      name: 'late frames during "click": arranging the frames',
    });
    expect(first?.lost).toBeCloseTo(150, 3);
    expect(second).toMatchObject({ kind: 'wait', worst: 300 });
    expect(second?.lost).toBeCloseTo(50, 3);
  });

  it('explains the wait of a drag by its longest frame, where it was', () => {
    const drag = span('action drag', 1000, 2000, { attributes: { 'applied.shown_ms': 400 } });
    const rows = [
      { at: 1500, interval: 20, work: 20, plots: 20 },
      { at: 2500, interval: 120, work: 110, arrows: 110 },
      { at: 9000, interval: 500, work: 500, layout: 500 },
    ];
    const found = worstPoints([recorded([drag], rows)]).find(({ kind }) => kind === 'wait');
    expect(found?.cause.parts[0]).toMatchObject({ what: 'unaccounted for' });
    expect(found?.cause.parts[1]).toMatchObject({ what: 'routing the arrows' });
  });

  it('says a page once, by its opening and not by the click that asked for it, and its kind', () => {
    const click = span('action click', 0, 10, {
      trace: 't',
      attributes: { 'applied.shown_ms': 900 },
    });
    const opening = span('open page', 5, 1500, {
      trace: 't',
      parent: click.id,
      attributes: { 'applied.page_kind': 'variables', 'applied.complete_ms': 1500 },
    });
    expect(worstPoints([recorded([click, opening])])).toMatchObject([
      { kind: 'wait', name: 'the wait after "open page (variables)"', lost: 500, worst: 1500 },
    ]);
  });

  it('makes one point of the scripts of a build, whose names change with the next', () => {
    const task = (name: string, start: number): Span =>
      span('long task', start, 100, {
        id: name,
        attributes: { 'applied.script': 'index-B7lG3Fa2.js', 'applied.function': name },
      });
    const rows = [
      { at: 1000, interval: 100 },
      { at: 2000, interval: 110 },
    ];
    const points = worstPoints([recorded([task('a', 900), task('b', 1890)], rows)]);
    expect(points).toMatchObject([
      { count: 2, name: 'late frames while nothing was asked: b of index.js' },
    ]);
  });

  it('says every time a point was too long, the longest first', () => {
    const [first] = pointsOf({ texts: 50 });
    expect(first?.times).toHaveLength(10);
    expect(first?.times[0]).toEqual({ ...first?.example, time: first?.worst });
    expect(first?.times.map(({ time }) => time)).toEqual(
      first?.times.map(({ time }) => time).sort((a, b) => b - a),
    );
  });

  it('counts for little what nobody asked for', () => {
    const poll = span('GET /v1/board', 0, 1100, { kind: 3 });
    const quick = span('GET /v1/links', 0, 150, { kind: 3 });
    const orphan = span('db read', 0, 900, { service: 'applied-server', parent: 'cut' });
    expect(worstPoints([recorded([poll, quick, orphan])])).toMatchObject([
      { kind: 'background', name: 'GET /v1/board, in the background', lost: 50 },
    ]);
  });

  it('keeps the middle play of several, and says how far apart they are', () => {
    const plays = [0, 100, 40].map((texts) => readRecording(makeRecording({ texts })));
    const [first] = worstPoints(plays);

    expect(first?.lost).toBeCloseTo(480, 0);
    expect(first?.least).toBe(0);
    expect(first?.most).toBeCloseTo(1080, 0);
    expect(first?.example.play).toBe(1);
    expect(first?.count).toBe(7);
  });
});
