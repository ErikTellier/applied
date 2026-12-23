// The session recorder (docs/specs/session-recorder.md, step S1), fetched when a recording starts: it fills
// the board's probe (probe.ts), and keeps every frame, action, opening, request and long task, and the page's
// figures each second, until it is stopped. All of it goes to the server every two seconds, outside a frame,
// which writes the files. The time all this takes is itself in the recording (`cost`).
//
// Nothing of what the project holds is kept: kinds, counts, sizes, times, the page's id and the server's
// routes.
import type { BoardEngine } from '../board/board-engine.js';
import { Actions, keyKind, type Cause, type Doing } from './actions.js';
import { elapsed, say, showDot } from './dot.js';
import { Frames, lateAfter } from './frames.js';
import { probe, REST, START } from './probe.js';
import { Requests, traceparent, type Asked } from './requests.js';
import {
  countedOf,
  metricsOf,
  newId,
  tracesOf,
  type Counted,
  type Fact,
  type Point,
  type Span,
} from './spans.js';

/** How often the figures are taken, in ms, and how many times before all is sent. */
const EVERY_MS = 1_000;
const SEND_EVERY = 2;

/** How long an opening may take before it is let go, not complete, in ms. */
const OPENING_MS = 30_000;

/** How long the stop waits for the requests and the changes under way, in ms. */
const LAST_MS = 2_000;

/** How many sendings may wait for a server that does not answer: past it, it has ended the recording itself. */
const MAX_WAITING = 40;

/** What the browser lets go with a page that closes, in bytes. */
const KEEPALIVE_BYTES = 60_000;

/** The times the clocks are compared, the quickest answer kept. */
const PINGS = 5;

/** How long the browser is given to say when they were answered, in ms. */
const CLOCK_MS = 200;

/** The laps timed for one's cost. */
const TRIAL_LAPS = 2_000;

/** The least the interface or the browser's paint takes of a late frame to be told, in ms. */
const TOLD_MS = 2;

const OWN = '/v1/sessions';
const HANDLED = [
  'click',
  'dblclick',
  'input',
  'pointerdown',
  'pointermove',
  'pointerup',
  'pointercancel',
  'wheel',
  'keydown',
];

declare const __COMMIT__: string | undefined;

/** A request index.html made before this code was here. */
interface BootAsked {
  id: string;
  url: string;
  asked?: number;
  answered?: number;
  status?: number;
  route?: string | null;
}

declare global {
  interface Window {
    /** The recording index.html started with `?record`, and what it asked for since. */
    sessionBoot?:
      | {
          trace: string;
          id: string;
          asked: BootAsked[];
          session: Promise<{ id: string } | undefined>;
          ready?: number;
        }
      | undefined;
    /** The recording under way, for a script that plays a journey: `stop` answers once every file is
     * written whole. */
    __recorder?: { id: string; stop: () => Promise<Kept> } | undefined;
  }
}

/** A recording kept: its id, and its folder on the server's PC. */
interface Kept {
  id: string;
  folder: string;
}

// The opening of the board or of a page, until all of it is drawn
interface Opening extends Cause {
  parent: string | undefined;
  name: 'open board' | 'open page';
  start: number;
  page: number;
  variables: boolean;
  preview: number | undefined;
  // When the last of what it asked for was read
  read: number;
  // A variables page is there: shown at the next frame
  there: boolean;
}

// The scripts of a frame that ran long, as Chromium names them
interface LongScript {
  startTime: number;
  duration: number;
  sourceURL?: string;
  sourceFunctionName?: string;
}

let running: Recorder | undefined;
let starting: Promise<void> | undefined;

/**
 * startRecording
 *
 * Returns: once a recording runs; rejects when the server starts none. Nothing more while one runs
 */
export function startRecording(): Promise<void> {
  if (running) {
    return Promise.resolve();
  }

  starting ??= begin().finally(() => {
    starting = undefined;
  });

  return starting;
}

/**
 * toggleRecording
 *
 * Purpose: the command of the stats overlay and of the app's menu: starts a recording, or stops the one under
 *          way, and says what became of it
 */
export function toggleRecording(): void {
  if (running) {
    running.stopAndSay();
  } else {
    startRecording().catch(() => {
      say('The recording could not start: the server does not answer.');
    });
  }
}

async function begin(): Promise<void> {
  const boot = window.sessionBoot;
  window.sessionBoot = undefined;
  // By an address object: a version's page sends the others to the version's own (api/versions.ts)
  const session = boot
    ? await boot.session
    : ((await (await own(OWN, 'POST')).json()) as { id?: string });

  if (typeof session?.id !== 'string') {
    throw new Error('No recording started.');
  }

  running = new Recorder(session.id, boot);
}

function own(path: string, method: string, body?: string, more?: RequestInit): Promise<Response> {
  return fetch(new URL(path, window.location.origin), {
    method,
    ...(body === undefined ? {} : { body, headers: { 'Content-Type': 'application/json' } }),
    ...more,
  });
}

// What held the page, and when
interface Held {
  name: string;
  start: number;
  end: number;
}

class Recorder {
  private readonly frames = new Frames(
    () => performance.now(),
    () => probe.engine?.stats.drawCalls ?? 0,
  );
  private readonly actions = new Actions(
    () => this.doing(),
    (span) => {
      this.spans.push(span);
    },
  );
  private readonly requests = new Requests(
    (method, path) => this.causeOf(method, path),
    (span) => {
      this.spans.push(span);
    },
    (cause, end) => {
      if (this.opening && cause === this.opening) {
        this.opening.read = Math.max(this.opening.read, end);
      }
    },
  );
  private spans: Span[] = [];
  private points: Point[] = [];
  private counted: Counted[] = [];
  // How many of the frames waiting were counted, and since when
  private countedRows = 0;
  private countedAt = performance.now();
  private longTasks: PerformanceEntry[] = [];
  private longScripts: LongScript[] = [];
  private opening: Opening | undefined;
  private engine: BoardEngine | undefined;
  private forget: (() => void) | undefined;
  private viewAtPress: unknown;
  // The event being handled: when it came, and when the page began to
  private eventAt = 0;
  private handling = 0;
  private saving: Cause | undefined;
  private memory = 0;
  // The screen's refresh, the least seen, in ms
  private refresh: number | undefined;
  // The page's clock's zero by the server's, in ms since the epoch
  private epoch = performance.timeOrigin;
  // Nothing is written before the clocks are compared: a shift in the middle would be a false gap
  private clocked = false;
  private readonly clock: Promise<void>;
  private cost = 0;
  private readonly lapCost: number;
  private gpu: string | undefined;
  private part = 0;
  private readonly waiting: { part: number; body: string }[] = [];
  private sendingNow: Promise<void> | undefined;
  private ticks = 0;
  // What held the page since the last look at the late frames, of which only theirs is told
  private held: Held[] = [];
  // Its message comes once the browser has laid the page out and painted it, when a frame's callbacks are over
  private readonly afterPaint = new MessageChannel();
  private ticked = 0;
  private drawing = false;
  private raf = 0;
  private stopped: Promise<Kept> | undefined;
  private over = false;
  private readonly leave = new AbortController();
  private readonly observers: PerformanceObserver[] = [];
  private readonly timer: number;
  private readonly hideDot: () => void;
  private readonly since: number;

  constructor(
    private readonly id: string,
    boot: Window['sessionBoot'],
  ) {
    const began = performance.now();
    this.lapCost = costOfLap();
    this.requests.listen();
    probe.lap = (part) => {
      this.frames.lap(part);
    };
    this.afterPaint.port1.onmessage = this.painted;
    probe.queued = () => {
      this.saving ??= this.actions.cause(performance.now());
    };
    probe.asked = () => {
      const asked = this.requests.ask('GET', '/v1/board/chunks');

      return {
        trace: traceparent(asked),
        done: (times) => {
          this.requests.told(asked, times);
        },
      };
    };
    this.watchPerson();
    this.watchLongTasks();
    this.watchWindow();

    if (boot) {
      this.openBoard(boot, began);
    }

    this.raf = requestAnimationFrame(this.tick);
    this.timer = window.setInterval(this.everySecond, EVERY_MS);
    // With the page's opening in it, it began with the page
    this.since = boot ? 0 : began;
    this.hideDot = showDot(this.since, () => {
      this.stopAndSay();
    });
    window.__recorder = { id, stop: () => this.stop() };
    this.clock = this.setClock();
    this.cost += performance.now() - began;
  }

  stopAndSay(): void {
    const length = elapsed(performance.now() - this.since);
    this.stop().then(
      ({ id }) => {
        sayKept(`Recorded, ${length}`, id);
      },
      () => {
        say(
          'The recording stopped, but the server did not answer: its last seconds may be missing.',
        );
      },
    );
  }

  /** Stops, once what is under way is over: its id and folder when every file is written whole. */
  stop(): Promise<Kept> {
    this.stopped ??= this.end();

    return this.stopped;
  }

  private async end(): Promise<Kept> {
    await this.clock;
    const until = performance.now() + LAST_MS;

    // A request without its end, a move without its write, would be a thread cut
    while (
      performance.now() < until &&
      (this.requests.waiting > 0 || (probe.engine?.editor.pending ?? 0) > 0)
    ) {
      await new Promise((done) => setTimeout(done, 50));
    }

    this.finish();
    this.queue();

    for (const wait of [0, 500, 1_000, 2_000]) {
      await new Promise((done) => setTimeout(done, wait));
      await this.send();

      if (this.waiting.length === 0) {
        break;
      }
    }

    const answer = await own(`${OWN}/${this.id}/stop`, 'POST');

    if (!answer.ok || this.waiting.length > 0) {
      throw new Error('The recording was not all kept.');
    }

    return (await answer.json()) as Kept;
  }

  // Nothing more is listened to; what is under way ends as it is
  private finish(): void {
    if (this.over) {
      return;
    }

    this.actions.finish();
    this.requests.settle(true);
    this.endOpening(undefined);
    this.takeFigures();
    this.over = true;
    probe.lap = undefined;
    probe.queued = undefined;
    this.afterPaint.port1.close();
    probe.asked = undefined;
    this.requests.rest();
    this.leave.abort();
    this.forget?.();
    cancelAnimationFrame(this.raf);
    window.clearInterval(this.timer);

    for (const observer of this.observers) {
      observer.disconnect();
    }

    this.hideDot();
    window.__recorder = undefined;

    if (running === this) {
      running = undefined;
    }
  }

  // Each animation frame: the one before is over, and shown
  private readonly tick = (at: number): void => {
    const began = performance.now();
    this.raf = requestAnimationFrame(this.tick);
    this.frames.frame(at);
    this.actions.frame(at);

    if (probe.engine !== this.engine) {
      this.follow(probe.engine);
    }

    if (this.opening) {
      this.watchOpening(this.opening, at);
    }

    this.ticked = performance.now();
    this.afterPaint.port2.postMessage(0);
    this.cost += performance.now() - began;
  };

  // The frame's callbacks are over, the board's draw among them: what came after it was the browser's
  private readonly painted = (): void => {
    this.hold('page paint', Math.max(this.ticked, this.frames.lastLap));
  };

  // What the interface shows has changed: React draws it, its effects included, in a microtask asked for by now or
  // by another listener of the same change, so that one asked for from the next is after it
  private watchInterface(): void {
    if (this.drawing) {
      return;
    }

    this.drawing = true;
    const start = performance.now();
    queueMicrotask(() => {
      queueMicrotask(() => {
        this.drawing = false;
        this.hold('page interface', start);
      });
    });
  }

  private hold(name: string, start: number): void {
    const end = performance.now();

    if (end - start >= TOLD_MS) {
      this.held.push({ name, start, end });
    }
  }

  // The page shown, watched for the opening of another
  private follow(engine: BoardEngine | undefined): void {
    this.forget?.();
    this.engine = engine;

    if (!engine) {
      return;
    }

    let { page } = engine.shell.get();

    if (this.opening?.name === 'open board') {
      this.opening.page = page;
      this.opening.variables = this.isVariables(page);
    }

    this.forget = engine.shell.subscribe(() => {
      this.watchInterface();
      const shown = engine.shell.get().page;

      if (shown !== page) {
        page = shown;
        this.openPage(page);
      }
    });
  }

  private isVariables(page: number): boolean {
    return (
      this.engine?.shell.get().notebook.pages.find(({ id }) => id === page)?.kind === 'variables'
    );
  }

  private openPage(page: number): void {
    const now = performance.now();
    this.endOpening(undefined);
    const cause = this.actions.cause(now);
    const start = this.handling > 0 ? this.eventAt : now;
    this.opening = {
      trace: cause?.trace ?? newId(16),
      id: newId(8),
      parent: cause?.id,
      name: 'open page',
      start,
      page,
      variables: this.isVariables(page),
      preview: undefined,
      read: start,
      there: false,
    };
  }

  // The board's opening, begun by index.html with `?record`: what it asked for, told as it is answered
  private openBoard(boot: NonNullable<Window['sessionBoot']>, began: number): void {
    const opening: Opening = {
      trace: boot.trace,
      id: boot.id,
      parent: undefined,
      name: 'open board',
      start: 0,
      page: 0,
      variables: false,
      preview: undefined,
      read: 0,
      there: false,
    };
    this.opening = opening;
    // What the recorder itself added to the opening: its start asked for, its own code fetched and run
    const [asked] = performance.getEntriesByName(new URL(OWN, window.location.href).href);
    const ready = boot.ready ?? began;
    this.own(opening, asked?.startTime ?? ready, ready);
    const code = performance
      .getEntriesByType('resource')
      .find(({ name }) => new URL(name).href === import.meta.url);
    this.own(opening, code?.startTime ?? began, began);
    const [board, preview] = [window.boardDescription, window.boardPreview];
    const told = (one: BootAsked): Asked => ({
      trace: opening.trace,
      id: one.id,
      cause: opening,
      method: 'GET',
      path: new URL(one.url, window.location.href).pathname,
      url: new URL(one.url, window.location.href).href,
      asked: one.asked ?? performance.now(),
      answered: one.answered,
      status: one.status,
      route: one.route,
    });

    // The description's answer is read by the page: listened to from here on
    window.boardDescription = board?.then((response) => {
      const [one] = boot.asked;
      return one ? this.requests.read(told(one), response) : response;
    });
    // The preview's was read by index.html, over once its picture is there
    preview
      ?.finally(() => {
        const one = boot.asked[1];

        if (one?.answered === undefined || this.over) {
          return;
        }

        this.requests.end({ ...told(one), received: performance.now() });
      })
      .catch(() => undefined);
  }

  private own(opening: Opening, start: number, end: number): void {
    this.spans.push({
      trace: opening.trace,
      id: newId(8),
      parent: opening.id,
      name: 'recorder start',
      start,
      end,
      facts: {},
    });
  }

  // Drawn before this frame began, it is on the screen
  private watchOpening(opening: Opening, at: number): void {
    const stats = this.engine?.stats;

    if (!stats || at - opening.start > OPENING_MS) {
      if (at - opening.start > OPENING_MS) {
        this.endOpening(undefined);
      }

      return;
    }

    if (opening.variables) {
      if (opening.there) {
        opening.preview = at;
        this.endOpening(at);
      }

      opening.there = document.querySelector('.vp') !== null;
      return;
    }

    if (stats.asleep || stats.drawAt <= opening.start || stats.drawAt > at) {
      return;
    }

    if (opening.name === 'open page') {
      opening.preview ??= at;
    } else if (stats.previewAt !== undefined && stats.previewAt <= at) {
      opening.preview ??= at;
    }

    if (
      opening.preview !== undefined &&
      stats.waitingChunks === 0 &&
      this.engine?.editor.arrows.working === false
    ) {
      this.endOpening(at);
    }
  }

  // The opening over: complete at a time, or cut short by another or by the stop
  private endOpening(complete: number | undefined): void {
    const { opening } = this;

    if (!opening) {
      return;
    }

    this.opening = undefined;
    const { trace, id, parent, name, start, preview, page, variables, read } = opening;
    const end = complete ?? performance.now();
    const facts: Record<string, Fact> = {
      page: { count: page },
      page_kind: { word: variables ? 'variables' : 'whiteboard' },
    };

    if (!variables && this.engine) {
      facts['objects'] = { count: this.shown() };
    }

    if (preview !== undefined) {
      facts['preview_ms'] = { ms: preview - start };
    }

    if (complete !== undefined) {
      facts['complete_ms'] = { ms: complete - start };
      const from = Math.min(Math.max(read, start), complete);
      this.spans.push({
        trace,
        id: newId(8),
        parent: id,
        name: 'draw',
        start: from,
        end: complete,
        facts: {},
      });
    }

    this.spans.push({ trace, id, parent, name, start, end, facts });
  }

  private shown(): number {
    const stats = this.engine?.stats;

    return stats && !stats.asleep ? stats.drawnSquares + stats.liveBricks : 0;
  }

  private doing(): Doing {
    const engine = probe.engine;

    if (!engine) {
      return { gesture: undefined, draws: false, panned: false, objects: 0 };
    }

    const { tool } = engine.shell.get();

    return {
      gesture: engine.selection.gestureKind,
      draws: tool !== 'select' && tool !== 'hand',
      panned: this.viewAtPress !== undefined && engine.view !== this.viewAtPress,
      objects: engine.selection.selected.size,
    };
  }

  // What a request sent now is a part of: a save, of the action that made the first of its changes; a poll of
  // nothing, once the board is open; the rest, of the opening under way, or of what the person has just done
  private causeOf(method: string, path: string): Cause | undefined {
    if (method === 'POST' && path.endsWith('/changes')) {
      const { saving } = this;
      this.saving = undefined;
      return saving;
    }

    if (
      this.opening?.name !== 'open board' &&
      method === 'GET' &&
      (path === '/v1/project' || path === '/v1/board')
    ) {
      return undefined;
    }

    return this.opening ?? this.actions.cause(performance.now());
  }

  private watchPerson(): void {
    const { signal } = this.leave;

    for (const type of HANDLED) {
      window.addEventListener(type, this.came, { capture: true, passive: true, signal });
      window.addEventListener(type, this.went, { passive: true, signal });
    }
  }

  private readonly came = (event: Event): void => {
    const at = event.timeStamp;
    this.eventAt = at;

    if (event instanceof PointerEvent && event.type.startsWith('pointer')) {
      this.pointed(event, at);
    } else if (event instanceof WheelEvent) {
      this.actions.wheel(at, event.ctrlKey);
    } else if (event instanceof KeyboardEvent) {
      const kind = keyKind(event, writes(event.target));

      if (kind !== undefined) {
        this.actions.key(at, kind);
      }
    }

    this.handling = performance.now();
    this.frames.laps += 1;
  };

  private readonly went = (): void => {
    if (this.handling > 0) {
      this.actions.worked(performance.now() - this.handling);
      this.handling = 0;
    }
  };

  private pointed(event: PointerEvent, at: number): void {
    const { target } = event;

    if (event.type === 'pointerdown') {
      // The dot's own press is the recorder's
      if (target instanceof Element && target.closest('.session-dot')) {
        return;
      }

      this.viewAtPress = probe.engine?.view;
      const on =
        target instanceof Element && target.closest('input[type="range"], [role="slider"]')
          ? 'slide'
          : target instanceof Element && target.closest('.surface-entry')
            ? 'turn'
            : 'press';
      this.actions.press(at, event.clientX, event.clientY, on);
    } else if (event.type === 'pointermove') {
      this.actions.move(at, event.clientX, event.clientY);
    } else {
      this.actions.release(at);
    }
  }

  private watchLongTasks(): void {
    const known = PerformanceObserver.supportedEntryTypes;
    const observe = (type: string, take: (entries: PerformanceEntry[]) => void): void => {
      if (known.includes(type)) {
        const observer = new PerformanceObserver((list) => {
          take(list.getEntries());
        });
        observer.observe({ type, buffered: this.opening !== undefined });
        this.observers.push(observer);
      }
    };
    observe('longtask', (entries) => {
      this.longTasks.push(...entries);
    });
    observe('long-animation-frame', (entries) => {
      for (const entry of entries) {
        this.longScripts.push(
          ...((entry as PerformanceEntry & { scripts?: LongScript[] }).scripts ?? []),
        );
      }
    });
  }

  private watchWindow(): void {
    const { signal } = this.leave;
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.hidden) {
          this.frames.pause();
          this.actions.finish();
        }
      },
      { signal },
    );
    // The page goes: what is left goes with it, as much as the browser lets
    window.addEventListener(
      'pagehide',
      () => {
        this.finish();
        this.queue(true);

        for (const { body } of this.waiting) {
          void own(`${OWN}/${this.id}`, 'POST', body, {
            keepalive: body.length < KEEPALIVE_BYTES,
          }).catch(() => undefined);
        }

        this.waiting.length = 0;
      },
      { signal },
    );
  }

  private readonly everySecond = (): void => {
    this.ticks += 1;
    const sends = this.ticks % SEND_EVERY === 0;

    // Outside a frame, while the page has nothing else to do; soon all the same
    requestIdleCallback(
      () => {
        if (this.over) {
          return;
        }

        const began = performance.now();
        this.takeFigures();

        if (sends && this.clocked) {
          this.queue();
          void this.send();
        }

        this.cost += performance.now() - began;
      },
      { timeout: EVERY_MS / 2 },
    );
  };

  // The second's figures: the page's, and its frames' intervals counted
  private takeFigures(): void {
    const at = performance.now();
    const point = (name: string, unit: string, value: number): void => {
      this.points.push({ name: `applied.${name}`, unit, at, value });
    };
    const { memory } = performance as Performance & { memory?: { usedJSHeapSize: number } };

    // Chromium may give the same figure for minutes: said again, it would be a false one
    if (memory && memory.usedJSHeapSize !== this.memory) {
      this.memory = memory.usedJSHeapSize;
      point('page.memory', 'By', this.memory);
    }

    if (this.engine) {
      const { stats } = this.engine;
      point('objects.loaded', '{object}', stats.loadedObjects);
      point('objects.shown', '{object}', this.shown());
      point('changes.waiting', '{change}', this.engine.editor.pending);
      point('chunks.loaded', '{chunk}', stats.loadedChunks);
    }

    const intervals = this.frames.columns[0]?.subarray(this.countedRows, this.frames.count) ?? [];
    const counted = countedOf(this.countedAt, at, intervals);
    this.countedRows = this.frames.count;
    this.countedAt = at;

    if (counted) {
      this.counted.push(counted);
    }
  }

  // The screen's refresh: a frame in five is as short as it can be, but in a session late all along
  private readRefresh(): void {
    const intervals = this.frames.columns[0]?.slice(0, this.frames.count).sort();
    const short = intervals?.[Math.floor(intervals.length / 5)];

    if (intervals && intervals.length >= 30 && short !== undefined && short > 1) {
      this.refresh = Math.min(this.refresh ?? short, short);
    }
  }

  private lateFrames(): void {
    const late = lateAfter(this.refresh);
    const { at, columns, count } = this.frames;
    const { held } = this;
    const told = new Set<Held>();
    const names = ['interval', 'work', 'layout', 'uploads', 'texts', 'arrows', 'plots'];

    for (let row = 0; row < count; row += 1) {
      const interval = columns[0]?.[row] ?? 0;

      if (interval <= late) {
        continue;
      }

      const end = at[row] ?? 0;
      const cause = this.actions.during(end - interval, end);
      const facts: Record<string, Fact> = {};

      for (const one of held) {
        // A press is answered before its frame begins, and what holds the page may go on into the next: told once
        if (one.start < end && one.end > end - interval && !told.has(one)) {
          told.add(one);
          this.spans.push({
            trace: cause?.trace ?? newId(16),
            id: newId(8),
            parent: cause?.id,
            ...one,
            facts: {},
          });
        }
      }

      names.forEach((name, column) => {
        facts[name] = { ms: columns[column]?.[row] ?? 0 };
      });
      facts['draws'] = { count: columns[7]?.[row] ?? 0 };
      this.spans.push({
        trace: cause?.trace ?? newId(16),
        id: newId(8),
        parent: cause?.id,
        name: 'frame late',
        start: end - interval,
        end,
        facts,
      });
    }

    // What a row still to come may hold is kept for it
    const until = at[count - 1] ?? 0;
    this.held = held.filter((one) => one.end > until && !told.has(one));
  }

  private longOnes(): void {
    for (const { startTime, duration } of this.longTasks) {
      const end = startTime + duration;
      const cause = this.actions.during(startTime, end);
      // The script that took the most of it
      let most: LongScript | undefined;

      for (const script of this.longScripts) {
        if (
          script.startTime < end &&
          script.startTime + script.duration > startTime &&
          script.duration > (most?.duration ?? 0)
        ) {
          most = script;
        }
      }

      const facts: Record<string, Fact> = {};
      // The page's code that waits for an answer goes on from the wrapped `fetch`: the browser then names this
      // file for all of it, which would be false. Better no script; what the recorder takes is its `cost`
      const file = most && !isRecorders(most.sourceURL) ? scriptOf(most.sourceURL) : undefined;

      if (most && file !== undefined) {
        facts['script'] = { word: file };

        // Another's (an extension's) is not named further
        if (file !== OTHER_SCRIPT && most.sourceFunctionName) {
          facts['function'] = { word: most.sourceFunctionName };
        }
      }

      this.spans.push({
        trace: cause?.trace ?? newId(16),
        id: newId(8),
        parent: cause?.id,
        name: 'long task',
        start: startTime,
        end,
        facts,
      });
    }

    this.longTasks = [];
    // One frame's scripts may be told after its task
    const old = performance.now() - 2 * EVERY_MS * SEND_EVERY;
    this.longScripts = this.longScripts.filter(({ startTime }) => startTime > old);
  }

  // All that is kept, made one sending
  private queue(last = false): void {
    this.requests.settle(false);
    this.readRefresh();
    this.lateFrames();
    this.longOnes();
    this.gpu ??= gpuName();
    const { spans, points, counted, epoch } = this;
    const block = this.frames.block(epoch);
    this.countedRows = 0;
    this.spans = [];
    this.points = [];
    this.counted = [];
    this.part += 1;
    const asked = new URLSearchParams(window.location.search);
    this.waiting.push({
      part: this.part,
      body: JSON.stringify({
        part: this.part,
        ...(last ? { last } : {}),
        ...(block ? { frames: base64(block) } : {}),
        ...(spans.length > 0 ? { traces: tracesOf(spans, epoch) } : {}),
        ...(points.length + counted.length > 0
          ? { metrics: metricsOf(points, counted, epoch) }
          : {}),
        about: {
          cost: Math.round((this.cost + this.frames.laps * this.lapCost) * 1_000) / 1_000,
          commit: typeof __COMMIT__ === 'string' ? __COMMIT__ : '',
          machine: {
            cores: navigator.hardwareConcurrency,
            ...(this.refresh === undefined ? {} : { rate: Math.round(1_000 / this.refresh) }),
            width: window.innerWidth,
            height: window.innerHeight,
            pixel_ratio: window.devicePixelRatio,
            ...(this.gpu === '' ? {} : { gpu: this.gpu }),
          },
          ...(asked.has('record') && asked.has('journey')
            ? {
                journey: {
                  name: asked.get('journey'),
                  play: Number(asked.get('play') ?? 1),
                  run: asked.get('run') ?? undefined,
                },
              }
            : {}),
        },
      }),
    });
  }

  // What waits sent, one after another; what the server does not take is kept for the next time
  private send(): Promise<void> {
    this.sendingNow ??= this.sendAll().finally(() => {
      this.sendingNow = undefined;
    });

    return this.sendingNow;
  }

  private async sendAll(): Promise<void> {
    for (let next = this.waiting[0]; next; next = this.waiting[0]) {
      let answer: { stopped?: string } | undefined;

      try {
        const response = await own(`${OWN}/${this.id}`, 'POST', next.body);
        answer = response.ok ? ((await response.json()) as { stopped?: string }) : undefined;
      } catch {
        answer = undefined;
      }

      if (!answer) {
        if (this.waiting.length > MAX_WAITING) {
          this.endedElsewhere('The recording stopped: the server does not answer.');
        }

        return;
      }

      this.waiting.shift();

      if (answer.stopped !== undefined) {
        this.endedElsewhere(
          answer.stopped === 'length'
            ? 'The recording stopped by itself after one hour. It is kept.'
            : answer.stopped === 'size'
              ? 'The recording stopped by itself at 200 MB. It is kept.'
              : 'The recording was stopped. It is kept.',
          true,
        );
        return;
      }
    }
  }

  // The server ended it: nothing more is kept, and it is said
  private endedElsewhere(words: string, kept = false): void {
    this.waiting.length = 0;

    if (!this.over) {
      this.finish();

      if (kept) {
        sayKept(words, this.id);
      } else {
        say(words);
      }
    }
  }

  // The page's times said by the server's clock: the middle of the quickest answer is when it read it. By the
  // browser's own times: the page's would be late by all its thread was busy, half of it a false shift
  private async setClock(): Promise<void> {
    const timings: PerformanceResourceTiming[] = [];
    const observer = new PerformanceObserver((list) => {
      timings.push(...(list.getEntries() as PerformanceResourceTiming[]));
    });
    observer.observe({ type: 'resource' });
    const answers = new Map<string, number>();

    try {
      for (let ping = 0; ping < PINGS; ping += 1) {
        const path = `${OWN}/clock?ping=${String(ping)}`;
        const { now } = (await (await own(path, 'GET')).json()) as { now: number };
        answers.set(new URL(path, window.location.origin).href, now);
      }

      await new Promise((done) => setTimeout(done, CLOCK_MS));
    } catch {
      // The page's own clock, on the same PC most often
    }

    timings.push(...(observer.takeRecords() as PerformanceResourceTiming[]));
    observer.disconnect();
    let quickest = Infinity;

    for (const { name, requestStart, responseStart } of timings) {
      const now = answers.get(name);
      const took = responseStart - requestStart;

      if (now !== undefined && requestStart > 0 && took < quickest) {
        quickest = took;
        this.epoch = now - requestStart - took / 2;
      }
    }

    this.clocked = true;
  }
}

// A recording that ended offered to be opened, with how many things were slow in it once a worker has read it: the
// board's own thread does nothing for it
function sayKept(words: string, id: string): void {
  const tell = say(words, id, 'Looking for what was slow…');
  import('../session-window/read.js')
    .then(({ readBeside }) => readBeside({ what: 'count', id }))
    .then(
      ({ slow }) => {
        tell(
          slow === 0
            ? 'Nothing was slow'
            : `${String(slow)} ${slow === 1 ? 'thing was' : 'things were'} slow`,
        );
      },
      () => {
        tell('');
      },
    );
}

/** The name given to a script that is not one of the app's. */
const OTHER_SCRIPT = 'other';

// A script's file, one of the app's own; `other` for any else; undefined when the browser does not say
function scriptOf(address: string | undefined): string | undefined {
  if (address === undefined || address === '') {
    return undefined;
  }

  const url = URL.canParse(address) ? new URL(address) : undefined;
  const file = url?.pathname.split('/').at(-1) ?? '';

  return url?.origin === window.location.origin && /^[\w.-]+\.[jt]sx?$/.test(file)
    ? file
    : OTHER_SCRIPT;
}

// Whether a script is the recorder's: its one file once built, those of its folder in development
function isRecorders(address: string | undefined): boolean {
  return address === import.meta.url || address?.includes('/src/session/') === true;
}

// Whether the keyboard writes in what has it
function writes(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLInputElement &&
      !['range', 'checkbox', 'radio', 'button'].includes(target.type)) ||
    (target instanceof HTMLElement && target.isContentEditable)
  );
}

// What one part of a frame said costs, in ms: timed on columns of its own
function costOfLap(): number {
  const frames = new Frames(
    () => performance.now(),
    () => 0,
  );
  const began = performance.now();

  for (let lap = 0; lap < TRIAL_LAPS; lap += 1) {
    frames.lap(lap % 2 === 0 ? START : REST);
  }

  return (performance.now() - began) / TRIAL_LAPS;
}

// The GPU's name, asked of a context of its own, let go at once; '' when the browser does not say
function gpuName(): string {
  const gl = document.createElement('canvas').getContext('webgl');
  const names = gl?.getExtension('WEBGL_debug_renderer_info');
  const name = gl && names ? String(gl.getParameter(names.UNMASKED_RENDERER_WEBGL)) : '';
  gl?.getExtension('WEBGL_lose_context')?.loseContext();

  return name;
}

const TEXT_BYTES = 8_192;

function base64(bytes: Uint8Array): string {
  let text = '';

  for (let from = 0; from < bytes.length; from += TEXT_BYTES) {
    text += String.fromCharCode(...bytes.subarray(from, from + TEXT_BYTES));
  }

  return btoa(text);
}
