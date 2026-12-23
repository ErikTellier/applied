// The requests of a recording (docs/specs/session-recorder.md, step S1): the page's `fetch` and its
// XMLHttpRequest wrapped in one place while it runs, so that each request to the server carries W3C's
// `traceparent` and is timed until its answer is read; and those the workers and index.html make, told to it.
// A span has the request's route as the server gives it, never its address, which may hold words searched for.
import { apiAddress } from '../api/versions.js';
import type { Cause } from './actions.js';
import type { WorkerTimes } from './probe.js';
import { CLIENT, newId, type Fact, type Span } from './spans.js';

/** The recorder's own requests, which are not recorded. */
const OWN = '/v1/sessions';

/** The header the server gives the route by. */
const ROUTE_HEADER = 'x-applied-route';

/** How long an answer may wait to be read before its request is over without, in ms: many only look at the
 * status. */
const UNREAD_MS = 5_000;

/** How long the browser may take to give a request's own times, in ms. */
const TIMING_MS = 1_000;

/**
 * Asked
 *
 * Usage:  a request made: its span's thread, id and cause, its method and path, and its times as they come (ms
 *         by the page's clock): when it asked, had the answer's start, its end, and had read it.
 */
export interface Asked {
  trace: string;
  id: string;
  cause: Cause | undefined;
  method: string;
  path: string;
  /** Its whole address, to find the browser's own times of it: never written. None for a worker's. */
  url?: string | undefined;
  asked: number;
  answered?: number | undefined;
  received?: number | undefined;
  /** When its decoding began, where the page does it itself. */
  parsing?: number | undefined;
  decoded?: number | undefined;
  status?: number | undefined;
  route?: string | null | undefined;
  /** The class of what went wrong, never its message. */
  error?: string | undefined;
}

/**
 * Requests
 *
 * Usage:  `listen()` wraps the page's requests and `rest()` gives them back; `ask` and `end` for a request made
 *         elsewhere; `settle`, at each sending, for the spans of those over; `waiting` how many are under way.
 * Purpose: a span is made a moment after its request, once the browser has given the times of its first and last
 *          bytes: the page's own are when it noticed, late by all the time its thread was busy
 */
export class Requests {
  private readonly open = new Set<Asked>();
  // Those over, their spans to make; the browser's times not matched yet
  private over: { asked: Asked; end: number }[] = [];
  private timings: PerformanceResourceTiming[] = [];
  private observer: PerformanceObserver | undefined;
  // The page's own, to call and to give back
  private before: typeof window.fetch | undefined;
  private fetchBefore: PropertyDescriptor | undefined;
  private requestBefore: typeof XMLHttpRequest | undefined;

  constructor(
    private readonly causeOf: (method: string, path: string) => Cause | undefined,
    private readonly keep: (span: Span) => void,
    private readonly ended: (cause: Cause | undefined, end: number) => void = () => undefined,
  ) {}

  /** The requests not answered yet. */
  get waiting(): number {
    let waiting = 0;

    for (const { answered } of this.open) {
      waiting += answered === undefined ? 1 : 0;
    }

    return waiting;
  }

  listen(): void {
    if (typeof PerformanceObserver !== 'undefined') {
      this.observer = new PerformanceObserver((list) => {
        this.took(list.getEntries());
      });
      // Those of index.html too, made before this
      this.observer.observe({ type: 'resource', buffered: true });
    }

    this.before = window.fetch.bind(window);
    this.fetchBefore = Object.getOwnPropertyDescriptor(window, 'fetch');
    window.fetch = this.fetch;
    this.requestBefore = window.XMLHttpRequest;
    window.XMLHttpRequest = this.timedRequest();
  }

  rest(): void {
    if (this.fetchBefore) {
      Object.defineProperty(window, 'fetch', this.fetchBefore);
    }

    if (this.requestBefore) {
      window.XMLHttpRequest = this.requestBefore;
    }

    this.observer?.disconnect();
  }

  ask(method: string, path: string, url?: string): Asked {
    const cause = this.causeOf(method, path);
    const asked: Asked = {
      trace: cause?.trace ?? newId(16),
      id: newId(8),
      cause,
      method,
      path,
      url,
      asked: performance.now(),
    };
    this.open.add(asked);

    return asked;
  }

  /** A worker's request answered, its times by the epoch; undefined for one the page gave up. */
  told(asked: Asked, times: WorkerTimes | undefined): void {
    if (!times) {
      this.open.delete(asked);
      return;
    }

    const at = (time: number): number | undefined =>
      time === 0 ? undefined : time - performance.timeOrigin;
    asked.asked = at(times.asked) ?? asked.asked;
    asked.answered = at(times.answered);
    asked.received = at(times.received);
    asked.decoded = at(times.decoded);
    asked.status = times.status === 0 ? undefined : times.status;
    asked.route = times.route;
    this.end(asked);
  }

  /** The spans of the requests over, those nobody read among them once that is sure; all of them as the
   * recording ends. */
  settle(all: boolean): void {
    const now = performance.now();

    for (const asked of this.open) {
      if (asked.answered !== undefined && (all || now - asked.answered > UNREAD_MS)) {
        this.end(asked);
      }
    }

    this.took(this.observer?.takeRecords() ?? []);
    this.over = this.over.filter(({ asked, end }) => {
      const timing = this.timingOf(asked);

      if (!all && !timing && asked.url !== undefined && now - end < TIMING_MS) {
        return true;
      }

      if (timing && asked.answered !== undefined) {
        asked.answered = timing.responseStart;
        asked.received &&= Math.min(timing.responseEnd, asked.received);
      }

      this.write(asked, end);

      return false;
    });
    this.timings = this.timings.filter(({ startTime }) => now - startTime < 60_000);
  }

  end(asked: Asked): void {
    this.open.delete(asked);
    const end = asked.decoded ?? asked.received ?? asked.answered ?? performance.now();
    this.over.push({ asked, end });
    this.ended(asked.cause, end);
  }

  private took(entries: PerformanceEntryList): void {
    for (const entry of entries) {
      if (pathOf(entry.name) !== undefined) {
        this.timings.push(entry as PerformanceResourceTiming);
      }
    }
  }

  // The browser's times of a request, its own alone: the first of that address asked for since
  private timingOf(asked: Asked): PerformanceResourceTiming | undefined {
    const index = this.timings.findIndex(
      ({ name, startTime, responseStart }) =>
        name === asked.url && startTime >= asked.asked - 1 && responseStart > 0,
    );

    return index < 0 ? undefined : this.timings.splice(index, 1)[0];
  }

  private write(asked: Asked, end: number): void {
    const { trace, id, cause, method, answered, received, decoded, status, error } = asked;
    const route = asked.route ?? shortRoute(asked.path);
    const facts: Record<string, Fact> = {
      'http.request.method': { word: method },
      'http.route': { word: route },
    };

    if (status !== undefined) {
      facts['http.response.status_code'] = { count: status };
    }

    if (answered !== undefined) {
      facts['wait_ms'] = { ms: answered - asked.asked };
    }

    if (error !== undefined) {
      facts['error.type'] = { word: error };
    }

    this.keep({
      trace,
      id,
      parent: cause?.id,
      name: `${method} ${route}`,
      kind: CLIENT,
      start: asked.asked,
      end,
      facts,
      failed: status === undefined || status >= 400,
    });

    if (answered !== undefined && received !== undefined) {
      this.keep(partOf(asked, 'receive', answered, received));

      if (decoded !== undefined) {
        this.keep(partOf(asked, 'decode', asked.parsing ?? received, decoded));
      }
    }
  }

  /**
   * read
   *
   * Args:    asked: a request answered; response: its answer
   * Returns: the same answer, its request over once it is read
   */
  read(asked: Asked, response: Response): Response {
    asked.answered ??= performance.now();
    asked.status = response.status;
    asked.route = response.headers.get(ROUTE_HEADER);

    // Nothing to read (304, 204)
    if (response.body === null) {
      this.end(asked);
      return response;
    }

    const received = <T>(body: T): T => {
      asked.received = performance.now();
      this.end(asked);
      return body;
    };
    const lost = (error: unknown): never => {
      asked.error = nameOf(error);
      this.end(asked);
      throw error;
    };
    // The answer's own methods, with their times; its JSON read in two steps, as the browser does it
    const text = response.text.bind(response);
    const blob = response.blob.bind(response);
    const arrayBuffer = response.arrayBuffer.bind(response);
    Object.assign(response, {
      text: () => text().then(received, lost),
      blob: () => blob().then(received, lost),
      arrayBuffer: () => arrayBuffer().then(received, lost),
      json: async (): Promise<unknown> => {
        const words = await text().catch(lost);
        asked.received = performance.now();
        asked.parsing = asked.received;

        try {
          return JSON.parse(words) as unknown;
        } finally {
          asked.decoded = performance.now();
          this.end(asked);
        }
      },
    });

    return response;
  }

  private readonly fetch: typeof window.fetch = async (input, init) => {
    const before = this.before ?? fetch;
    const address = input instanceof Request ? input.url : input;
    const path = pathOf(address);

    if (path === undefined) {
      return before(input, init);
    }

    const of = input instanceof Request ? input : undefined;
    const asked = this.ask(
      (init?.method ?? of?.method ?? 'GET').toUpperCase(),
      path,
      whole(typeof address === 'string' ? apiAddress(address) : address),
    );
    const headers = new Headers(init?.headers ?? of?.headers);
    headers.set('traceparent', traceparent(asked));

    try {
      return this.read(asked, await before(input, { ...init, headers }));
    } catch (error) {
      asked.error = nameOf(error);
      this.end(asked);
      throw error;
    }
  };

  // The page's XMLHttpRequest, its sending told (a picture's, whose progress `fetch` does not give)
  private timedRequest(): typeof XMLHttpRequest {
    const sending = (request: XMLHttpRequest, method: string, address: string): void => {
      this.sending(request, method, address);
    };

    return class extends XMLHttpRequest {
      private method = 'GET';
      private address = '';

      override open(
        method: string,
        url: string | URL,
        async = true,
        user?: string | null,
        password?: string | null,
      ): void {
        this.method = method.toUpperCase();
        this.address = whole(url);
        super.open(method, url, async, user, password);
      }

      override send(body?: Document | XMLHttpRequestBodyInit | null): void {
        sending(this, this.method, this.address);
        super.send(body);
      }
    };
  }

  private sending(request: XMLHttpRequest, method: string, address: string): void {
    const path = pathOf(address);

    if (path === undefined) {
      return;
    }

    const asked = this.ask(method, path, address);
    request.setRequestHeader('traceparent', traceparent(asked));
    request.addEventListener('readystatechange', () => {
      if (request.readyState === XMLHttpRequest.HEADERS_RECEIVED) {
        asked.answered = performance.now();
        asked.status = request.status;
        asked.route = request.getResponseHeader(ROUTE_HEADER);
      }
    });
    request.addEventListener('loadend', () => {
      if (asked.answered !== undefined) {
        asked.received = performance.now();
      }

      this.end(asked);
    });
  }
}

/**
 * traceparent
 *
 * Args:    of: a request
 * Returns: the header that names it to the server, as W3C writes it
 */
export function traceparent(of: Cause): string {
  return `00-${of.trace}-${of.id}-01`;
}

const whole = (address: string | URL): string => new URL(address, window.location.href).href;

const nameOf = (error: unknown): string => (error instanceof Error ? error.name : 'Error');

const partOf = (asked: Asked, name: string, start: number, end: number): Span => ({
  trace: asked.trace,
  id: newId(8),
  parent: asked.id,
  name,
  start,
  end,
  facts: {},
});

// The path of a request to our server that is to be recorded, without its query; undefined for any other
function pathOf(address: string | URL): string | undefined {
  const url = new URL(address, window.location.href);

  return url.origin === window.location.origin &&
    url.pathname.startsWith('/v1/') &&
    url.pathname !== OWN &&
    !url.pathname.startsWith(`${OWN}/`)
    ? url.pathname
    : undefined;
}

// A route for a request the server never answered: its first word, one of the code's own
function shortRoute(path: string): string {
  const word = path.split('/')[2] ?? '';

  return /^[a-z-]+$/.test(word) ? `/v1/${word}` : '/v1';
}
