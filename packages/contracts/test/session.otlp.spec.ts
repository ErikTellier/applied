// A recording for OpenTelemetry (docs/specs/session-recorder.md, item 15): the frames as metrics, the lines
// gathered into requests, and the rules of OTLP's JSON held.
import { frameMetrics, gathered, otlpFaults, type OtlpRequest } from '../src/session.otlp.js';
import { readLines, readRecording } from '../src/session.recording.js';
import { makeRecording, STARTED } from './session-generator.js';

const traces = (span: unknown): OtlpRequest => ({
  resourceSpans: [{ scopeSpans: [{ spans: [span] }] }],
});
const good = {
  traceId: '5b8efff798038103d269b633813fc60c',
  spanId: 'eee19b7ec3c1b174',
  parentSpanId: '',
  name: 'action move',
  kind: 1,
  startTimeUnixNano: '1544712660000000000',
  endTimeUnixNano: '1544712661000000000',
  attributes: [{ key: 'applied.objects', value: { intValue: '-3' } }],
  status: { code: 0 },
};

describe('frameMetrics', () => {
  it('gives a point a second: the worst frame, the time added up, the late ones', () => {
    const recording = readRecording(makeRecording({ seconds: 3, texts: 50 }));
    const requests = frameMetrics(recording);

    expect(requests.flatMap(otlpFaults)).toEqual([]);
    const read = readRecording({ metrics: requests.map((one) => JSON.stringify(one)).join('\n') });
    const values = (name: string): number[] =>
      read.series.find((series) => series.name === name)?.values ?? [];

    // Seven parts a second, the interval first; the text is typed in the third second
    expect(values('applied.frame.worst')).toHaveLength(7 * 4);
    expect(values('applied.frame.worst')[14]).toBeCloseTo(74.67, 1);
    expect(values('applied.frame.time').at(-7)).toBeCloseTo(3000, -2);
    expect(values('applied.frame.count').at(-1)).toBe(recording.frames.count);
    expect(values('applied.frame.late')).toEqual([0, 0, 1, 1]);
    expect(read.series[0]?.at[0]).toBe(STARTED + 1000);
  });

  it('cuts a long recording into requests, and gives none without frames', () => {
    expect(frameMetrics(readRecording(makeRecording({ seconds: 600 }))).length).toBeGreaterThan(4);
    expect(frameMetrics(readRecording({}))).toEqual([]);
  });
});

describe('gathered', () => {
  it('makes few requests of many lines, none larger than asked', () => {
    const { lines } = readLines(makeRecording().traces ?? '');
    const requests = gathered(lines, 20_000);
    const spans = (all: OtlpRequest[]): number =>
      readRecording({ traces: all.map((one) => JSON.stringify(one)).join('\n') }).spans.length;

    expect(requests.length).toBeLessThan(lines.length / 2);
    expect(Math.max(...requests.map((one) => JSON.stringify(one).length))).toBeLessThan(20_100);
    expect(spans(requests)).toBe(spans(lines));
    expect(requests.flatMap(otlpFaults)).toEqual([]);
  });

  it('sends a line larger than that alone, and nothing for nothing', () => {
    expect(gathered([traces(good), traces(good)], 10)).toHaveLength(2);
    expect(gathered([], 10)).toEqual([]);
    expect(gathered([{ resourceSpans: 3 }], 10)).toEqual([{ resourceSpans: [] }]);
  });
});

describe('otlpFaults', () => {
  it('takes what the rules allow', () => {
    expect(otlpFaults(traces(good))).toEqual([]);
    expect(
      otlpFaults({
        resourceMetrics: [
          {
            scopeMetrics: [
              {
                metrics: [
                  {
                    name: 'applied.frame.interval',
                    histogram: {
                      aggregationTemporality: 1,
                      dataPoints: [
                        {
                          timeUnixNano: '1',
                          count: '2',
                          sum: 33.4,
                          bucketCounts: ['1', '1'],
                          explicitBounds: [16.7],
                        },
                      ],
                    },
                  },
                ],
              },
            ],
          },
        ],
      }),
    ).toEqual([]);
  });

  it.each([
    [{ traceId: 'W47/95gDgQPSabYzgT/GDA==' }, 'traceId: not 32 hexadecimal digits, not all 0'],
    [{ spanId: '0000000000000000' }, 'spanId: not 16 hexadecimal digits, not all 0'],
    [{ parentSpanId: 'abc' }, 'parentSpanId: not 16 hexadecimal digits, not all 0'],
    [{ startTimeUnixNano: 1544712660000000000 }, 'startTimeUnixNano: not nanoseconds as a string'],
    [{ kind: 'SPAN_KIND_SERVER' }, 'kind: not an enum as a number'],
    [{ status: { code: 'OK' } }, 'status.code: not an enum as a number'],
    [{ end_time: '1' }, 'end_time: not in lowerCamelCase'],
    [
      { attributes: [{ key: 'a', value: { intValue: 3 } }] },
      'attributes[0].value.intValue: not a 64-bit integer as a string',
    ],
    [{ attributes: [{ value: { doubleValue: '3' } }] }, 'attributes[0]: no key'],
    [{ events: [{ explicitBounds: ['1'], bucketCounts: [1] }] }, 'events[0].bucketCounts'],
    [{ sum: '3' }, 'sum: not a number, or a sum'],
  ])('refuses %j', (wrong, fault) => {
    const place = 'resourceSpans[0].scopeSpans[0].spans[0]';
    const faults = otlpFaults(traces({ ...good, ...wrong }));
    expect(faults.some((one) => one.startsWith(`${place}.${fault}`))).toBe(true);
  });

  it('refuses what is no request, and what is missing', () => {
    expect(otlpFaults({})).toEqual(['neither resourceSpans nor resourceMetrics']);
    expect(otlpFaults(traces({}))).toHaveLength(5);
    expect(otlpFaults(traces(3))).toHaveLength(5);
  });
});
