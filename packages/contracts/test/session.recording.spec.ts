// A recording read back (docs/specs/session-recorder.md, "The files of a recording"): what is in the files,
// whole, cut anywhere, or not ours at all.
import { FRAME_COLUMNS, readFrames, readRecording } from '../src/session.recording.js';
import { frameBlock, joined, makeRecording, STARTED } from './session-generator.js';

const line = (value: unknown): string => `${JSON.stringify(value)}\n`;
const spansOf = (...spans: unknown[]): string =>
  line({ resourceSpans: [{ scopeSpans: [{ spans }] }] });
const metricsOf = (...metrics: unknown[]): string =>
  line({ resourceMetrics: [{ scopeMetrics: [{ metrics }] }] });

describe('readRecording', () => {
  it('reads a whole recording', () => {
    const read = readRecording(makeRecording({ seconds: 6, play: 2 }));

    expect(read.cut).toEqual({ lines: 0, blocks: 0, session: false });
    expect(read.info).toMatchObject({
      version: 1,
      id: 'made-1',
      started: STARTED,
      ended: STARTED + 6000,
      stopped: 'person',
      app: { version: '0.4.0', commit: 'abc1234' },
      place: 'browser',
      machine: { cores: 16, rate: 60 },
      journey: { name: 'example', play: 2, run: 'run-1' },
      cost: 12.5,
    });
    expect(read.frames.count).toBe(360);
    expect(read.series.map(({ name, at }) => [name, at.length])).toEqual([
      ['applied.page.memory', 6],
      ['applied.server.memory', 6],
    ]);

    const write = read.spans.find((span) => span.name === 'db write');
    const server = read.spans.find((span) => span.id === write?.parent);
    const client = read.spans.find((span) => span.id === server?.parent);
    expect(write).toMatchObject({ service: 'applied-server', kind: 1, failed: false });
    expect(write?.duration).toBeCloseTo(6, 6);
    expect(client).toMatchObject({ name: 'POST /v1/changes', kind: 3, service: 'applied-web' });
    expect(client?.attributes).toEqual({ 'http.route': '/v1/changes' });
  });

  it('reads one cut at any byte, and says that something is left out', () => {
    const files = makeRecording({ seconds: 6 });
    const whole = readRecording(files);

    for (let share = 0; share < 1; share += 0.013) {
      const at = (length: number): number => Math.floor(length * share);
      const cut = readRecording({
        traces: files.traces?.slice(0, at(files.traces.length)),
        metrics: files.metrics?.slice(0, at(files.metrics.length)),
        frames: files.frames?.subarray(0, at(files.frames.length)),
      });

      expect(cut.cut.session).toBe(true);
      expect(cut.spans).toEqual(whole.spans.slice(0, cut.spans.length));
      expect(cut.frames.at).toEqual(whole.frames.at.subarray(0, cut.frames.count));
      expect(cut.info.ended).toBeGreaterThanOrEqual(cut.info.started);
    }

    const cut = readRecording({ ...files, traces: files.traces?.slice(0, -20) });
    expect(cut.cut.lines).toBe(1);
  });

  it('dates one without session.json from its frames and its spans', () => {
    const { traces, frames } = makeRecording({ seconds: 2 });

    expect(readRecording({ frames }).info.started).toBeCloseTo(STARTED, 1);
    expect(readRecording({ frames }).info.ended).toBeGreaterThan(STARTED + 1990);
    expect(readRecording({ traces }).info.started).toBe(STARTED + 200);
    expect(readRecording({})).toMatchObject({
      info: { started: 0, ended: 0, journey: undefined, cost: undefined },
      spans: [],
    });
  });

  it('takes nothing for granted in a file that is not ours', () => {
    const read = readRecording({
      session: '{"started":"soon","journey":{"name":"x"},"machine":{"cores":{},"gpu":"g"}}',
      traces: [
        '3\nnull\n',
        line({ resourceSpans: 4 }),
        spansOf(
          { name: 'no id', startTimeUnixNano: '1' },
          { spanId: 'a1', name: 'no date' },
          { spanId: 'a2', startTimeUnixNano: '2000000', endTimeUnixNano: 'never', kind: 'x' },
          {
            spanId: 'a3',
            parentSpanId: '',
            startTimeUnixNano: 3e6,
            endTimeUnixNano: '1000000',
            status: { code: 2 },
            attributes: [
              { key: 'yes', value: { boolValue: true } },
              { key: 'half', value: { doubleValue: 0.5 } },
              { key: 'list', value: { arrayValue: {} } },
              { value: { intValue: '3' } },
            ],
          },
        ),
      ].join(''),
      metrics: metricsOf(
        {
          name: 'h',
          histogram: {
            dataPoints: [
              { timeUnixNano: '1000000', count: '4', sum: 10 },
              { timeUnixNano: '2000000', count: '0', sum: 0 },
              { count: '4', sum: 10 },
            ],
          },
        },
        { name: 's', sum: { dataPoints: [{ timeUnixNano: '1000000', asInt: '7' }] } },
      ),
    });

    expect(read.cut.lines).toBe(2);
    expect(read.spans.map(({ id, duration, failed }) => [id, duration, failed])).toEqual([
      ['a2', 0, false],
      ['a3', 0, true],
    ]);
    expect(read.spans[1]?.attributes).toEqual({ yes: true, half: 0.5 });
    expect(read.series.map(({ values }) => values)).toEqual([[2.5], [7]]);
    expect(read.info).toMatchObject({
      machine: { gpu: 'g' },
      journey: { name: 'x', play: 1, run: '' },
    });
  });
});

describe('readFrames', () => {
  it('keeps every column, and puts back in order two sendings that crossed', () => {
    const row = (at: number): { at: number } & Record<(typeof FRAME_COLUMNS)[number], number> => ({
      at,
      interval: at,
      work: 2,
      layout: 3,
      uploads: 4,
      texts: 5,
      arrows: 6,
      plots: 7,
      draws: 8,
    });
    const { frames, blocks } = readFrames(
      joined([frameBlock([row(30), row(40)]), frameBlock([row(10), row(20)])]),
    );

    expect(blocks).toBe(0);
    expect([...frames.at]).toEqual([10, 20, 30, 40]);
    expect([...frames.interval]).toEqual([10, 20, 30, 40]);
    expect(FRAME_COLUMNS.slice(1).map((column) => frames[column][3])).toEqual([
      2, 3, 4, 5, 6, 7, 8,
    ]);
  });

  it('stops at what is not a block', () => {
    const block = frameBlock([{ at: 1 }]);
    expect(readFrames(joined([block, new Uint8Array(60)]))).toMatchObject({
      frames: { count: 1 },
      blocks: 1,
    });
  });
});
