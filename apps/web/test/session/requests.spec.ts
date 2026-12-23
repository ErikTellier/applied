// @vitest-environment jsdom
// The page's requests as a recording keeps them (docs/specs/session-recorder.md, step S1): marked for the server,
// timed until they are read, named by their route and never by their address; given back as they were.
import type { Cause } from '@/session/actions.js';
import { Requests } from '@/session/requests.js';
import { nanos, tracesOf, countedOf, metricsOf, type Span } from '@/session/spans.js';

const CAUSE: Cause = { trace: 'a'.repeat(32), id: 'b'.repeat(16) };

const setup = (
  answer: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): { requests: Requests; kept: Span[]; asked: Headers[] } => {
  const kept: Span[] = [];
  const asked: Headers[] = [];
  const fake: typeof fetch = (input, init) => {
    asked.push(new Headers(init?.headers));
    return answer(input, init);
  };
  vi.stubGlobal('fetch', fake);
  const requests = new Requests(
    () => CAUSE,
    (span) => kept.push(span),
  );
  requests.listen();

  return { requests, kept, asked };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

const answered = (body: string | null, status = 200): Promise<Response> =>
  Promise.resolve(
    new Response(body, { status, headers: { 'x-applied-route': '/v1/bricks/{id}' } }),
  );

describe('Requests', () => {
  it('marks a request with its cause, and keeps it until its answer is read', async () => {
    const { requests, kept, asked } = setup(() => answered('{"words":"secret"}'));
    const response = await fetch('/v1/bricks/12?q=secret', { headers: { 'X-Kept': 'yes' } });
    expect(kept).toEqual([]);
    expect(await response.json()).toEqual({ words: 'secret' });
    requests.settle(true);
    const [request, receive, decode] = kept;
    expect(request).toMatchObject({
      trace: CAUSE.trace,
      parent: CAUSE.id,
      name: 'GET /v1/bricks/{id}',
      kind: 3,
      failed: false,
    });
    expect(asked[0]?.get('traceparent')).toBe(`00-${CAUSE.trace}-${request?.id ?? ''}-01`);
    expect(asked[0]?.get('x-kept')).toBe('yes');
    expect([receive?.name, decode?.name]).toEqual(['receive', 'decode']);
    expect([receive?.parent, decode?.parent]).toEqual([request?.id, request?.id]);
    expect(decode?.end).toBe(request?.end);
    expect(JSON.stringify(tracesOf(kept, 0))).not.toContain('secret');
    requests.rest();
  });

  it('says of a failure its status or its class alone', async () => {
    const { requests, kept } = setup((input) =>
      typeof input === 'string' && input.includes('gone')
        ? Promise.reject(new TypeError('secret'))
        : answered(null, 404),
    );
    await fetch('/v1/bricks/12');
    await expect(fetch('/v1/gone/Secret')).rejects.toThrow('secret');
    requests.settle(true);
    expect(kept.map(({ name, failed }) => [name, failed])).toEqual([
      ['GET /v1/bricks/{id}', true],
      ['GET /v1/gone', true],
    ]);
    expect(kept[1]?.facts['error.type']).toEqual({ word: 'TypeError' });
    expect(JSON.stringify(kept).toLowerCase()).not.toContain('secret');
    requests.rest();
  });

  it('leaves alone its own requests and the others’, and gives fetch back', async () => {
    const { requests, kept, asked } = setup(() => answered('{}'));
    await fetch('/v1/sessions/clock');
    await fetch('/assets/a.js');
    await fetch('https://elsewhere.test/v1/board');
    expect(kept).toEqual([]);
    expect(asked.some((headers) => headers.has('traceparent'))).toBe(false);
    requests.rest();
    await fetch('/v1/bricks/12');
    expect(asked.some((headers) => headers.has('traceparent'))).toBe(false);
  });

  it('ends an answer nobody read where it was answered', async () => {
    const { requests, kept } = setup(() => answered('{}'));
    await fetch('/v1/bricks/12');
    requests.settle(false);
    expect(kept).toEqual([]);
    requests.settle(true);
    expect(kept.map(({ name }) => name)).toEqual(['GET /v1/bricks/{id}']);
    requests.rest();
  });
});

describe('the browser’s own times', () => {
  it('replace those of a page too busy to notice', async () => {
    const real = globalThis.PerformanceObserver;
    let give: PerformanceObserverCallback = () => undefined;
    class Fake {
      constructor(callback: PerformanceObserverCallback) {
        give = callback;
      }

      observe = (): void => undefined;
      disconnect = (): void => undefined;
      takeRecords = (): PerformanceEntryList => [];
    }

    Object.assign(globalThis, { PerformanceObserver: Fake });

    try {
      const { requests, kept } = setup(() => answered('{}'));
      const asked = performance.now();
      const response = await fetch('/v1/bricks/12');
      const until = performance.now() + 30;

      while (performance.now() < until) {
        // The page's thread, busy
      }

      await response.json();
      const name = new URL('/v1/bricks/12', window.location.href).href;
      const timing = { name, startTime: asked, responseStart: asked + 1, responseEnd: asked + 3 };
      give(
        { getEntries: () => [timing] } as unknown as PerformanceObserverEntryList,
        {} as PerformanceObserver,
      );
      requests.settle(false);
      const [request, receive, decode] = kept;
      expect([receive?.start, receive?.end]).toEqual([asked + 1, asked + 3]);
      expect((decode?.start ?? 0) - (receive?.end ?? 0)).toBeGreaterThan(20);
      expect(request?.end).toBe(decode?.end);
      requests.rest();
    } finally {
      Object.assign(globalThis, { PerformanceObserver: real });
    }
  });
});

describe('the OTLP written', () => {
  it('holds every nanosecond a time has, past what a number does', () => {
    expect(nanos(1_798_020_930_123.25)).toBe('1798020930123250000');
  });

  it('writes measures as doubles, counts as strings, and a histogram whose counts add up', () => {
    const span = { trace: 't', id: 'i', name: 'n', start: 1, end: 2 };
    const facts = { shown_ms: { ms: 1.5 }, objects: { count: 3 }, 'http.route': { word: '/v1' } };
    expect(JSON.stringify(tracesOf([{ ...span, facts }], 0))).toContain(
      '"attributes":[{"key":"applied.shown_ms","value":{"doubleValue":1.5}},' +
        '{"key":"applied.objects","value":{"intValue":"3"}},' +
        '{"key":"http.route","value":{"stringValue":"/v1"}}]',
    );
    const counted = countedOf(0, 1_000, [5, 6, 2_000]);
    expect(countedOf(0, 1_000, [])).toBeUndefined();
    const written = JSON.stringify(metricsOf([], counted ? [counted] : [], 0));
    expect(written).toContain('"count":"3","sum":2011,"min":5,"max":2000');
    expect(written).toContain('"bucketCounts":["1","1","0"');
    expect(written).toContain('"aggregationTemporality":1');
  });
});
