// What the person does, while a session is recorded (docs/specs/session-recorder.md, step S1): a press, a
// drag, a wheel's turn, words typed, a key, each one action from its first event until the screen showed the
// last. Only the kind of it is kept: never which key, which button nor which words. Apart from the browser:
// recorder.ts gives it the events and the frames.
import { newId, type Fact, type Span } from './spans.js';

/** How long after its last event an action made of many may go on, in ms: the wheel's, the typing's. */
const WHEEL_REST_MS = 250;
const TYPING_REST_MS = 1_000;

/** How long after its end an action may still cause a request, in ms (a save gathered, a pause awaited). */
const CAUSES_MS = 1_000;

/** How far the pointer moves before a press is a drag, in px. */
const DRAG_PX = 4;

/** How many actions ended are kept, to say which one a late frame belongs to. */
const KEPT = 64;

// The gestures of the selection (selection.ts) said in the spec's words; the others by their own
const GESTURES: Record<string, string> = {
  rect: 'select',
  'group-resize': 'resize',
  'arrow-end': 'arrow',
  'arrow-segment': 'arrow',
  'curve-piece': 'arrow',
  'curve-point': 'arrow',
  connect: 'arrow',
};

/**
 * Doing
 *
 * Usage:  what the board says of a gesture under way.
 * Fields: gesture: the selection's, once it moves something; draws: whether the tool draws; panned: whether
 *         the view moved since the press; objects: how many are selected
 */
export interface Doing {
  gesture: string | undefined;
  draws: boolean;
  panned: boolean;
  objects: number;
}

/**
 * Press
 *
 * Usage:  where a press began: on a slider, on something turned in 3D, or elsewhere.
 */
export type Press = 'slide' | 'turn' | 'press';

interface Action {
  trace: string;
  id: string;
  kind: string;
  start: number;
  end: number;
  // When its last event was, and how long it may wait for another; no more once `closed`
  last: number;
  rest: number;
  closed: boolean;
  objects: number;
  shown: number;
  handled: number;
  // Its first event since the last frame, drawn at the next one; and that of the frame being drawn, shown
  // when the next begins: 0 for none
  asked: number;
  drawing: number;
}

interface Pressed {
  action: Action;
  on: Press;
  x: number;
  y: number;
  moved: boolean;
}

/** What a request or a frame is a part of. */
export interface Cause {
  trace: string;
  id: string;
}

/**
 * keyKind
 *
 * Args:    event: a key's press; typing: whether the keyboard writes in a field
 * Returns: the kind of action it is, undefined for none (a modifier alone)
 */
export function keyKind(
  event: Pick<KeyboardEvent, 'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey'>,
  typing: boolean,
): string | undefined {
  const { key } = event;

  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(key)) {
    return undefined;
  }

  if ((event.ctrlKey || event.metaKey) && !event.altKey) {
    const named: Record<string, string> = {
      z: event.shiftKey ? 'redo' : 'undo',
      y: 'redo',
      c: 'copy',
      x: 'cut',
      v: 'paste',
    };

    return named[key.toLowerCase()] ?? 'shortcut';
  }

  if (typing) {
    return 'type';
  }

  return key === 'Delete' || key === 'Backspace'
    ? 'delete'
    : key.startsWith('Arrow')
      ? 'nudge'
      : 'key';
}

/**
 * Actions
 *
 * Usage:  `press`, `move`, `release`, `wheel`, `key` for the person's events, `worked` for the time the page
 *         spent on them, `frame` at each animation frame, which ends those shown; `cause` for what a request
 *         sent now belongs to, `during` for what a time does.
 */
export class Actions {
  private pressed: Pressed | undefined;
  // The last action begun, and those not ended yet: under way, or waiting to be shown
  private now: Action | undefined;
  private live: Action[] = [];
  private readonly ended: Action[] = [];

  constructor(
    private readonly doing: () => Doing,
    private readonly keep: (span: Span) => void,
  ) {}

  press(at: number, x: number, y: number, on: Press): void {
    const action = this.begin('click', at, Infinity);
    this.pressed = { action, on, x, y, moved: false };
  }

  move(at: number, x: number, y: number): void {
    const { pressed } = this;

    if (pressed) {
      pressed.moved ||= Math.hypot(x - pressed.x, y - pressed.y) >= DRAG_PX;
      this.event(pressed.action, at);
    }
  }

  release(at: number): void {
    const { pressed } = this;

    if (pressed) {
      this.look();
      this.event(pressed.action, at);
      this.pressed = undefined;
      pressed.action.closed = true;
    }
  }

  wheel(at: number, zooms: boolean): void {
    this.repeat(zooms ? 'zoom' : 'scroll', at, WHEEL_REST_MS);
  }

  key(at: number, kind: string): void {
    // A key while a drag is under way (Escape, Space) is a part of it
    if (this.pressed) {
      this.event(this.pressed.action, at);
    } else if (kind === 'type' || kind === 'nudge') {
      this.repeat(kind, at, TYPING_REST_MS);
    } else {
      this.begin(kind, at, 0).closed = true;
    }
  }

  /** The time the page spent on the events just come. */
  worked(ms: number): void {
    if (this.now) {
      this.now.handled += ms;
    }
  }

  /**
   * frame
   *
   * Args:    at: the animation frame's time: the frame before is on the screen
   */
  frame(at: number): void {
    if (this.pressed?.moved) {
      this.look();
    }

    for (let i = this.live.length - 1; i >= 0; i -= 1) {
      const action = this.live[i];

      if (!action) {
        continue;
      }

      if (action.drawing > 0) {
        action.shown = Math.max(action.shown, at - action.drawing);
        action.end = at;
      }

      action.drawing = action.asked;
      action.asked = 0;

      if (!action.closed && at - action.last > action.rest) {
        action.closed = true;
      }

      if (action.closed && action.drawing === 0) {
        this.live.splice(i, 1);
        this.end(action);
      }
    }
  }

  /** The recording stops, or the window goes out of sight: what is under way ends as it is. */
  finish(): void {
    const live = this.live;
    this.live = [];
    live.forEach((action) => {
      this.end(action);
    });
    this.pressed = undefined;
    this.now = undefined;
  }

  /**
   * cause
   *
   * Args:    at: now
   * Returns: the action a request sent now belongs to: the one under way, or ended a moment ago
   */
  cause(at: number): Cause | undefined {
    const { now } = this;

    return now && (!now.closed || at - Math.max(now.end, now.last) <= CAUSES_MS) ? now : undefined;
  }

  /**
   * during
   *
   * Args:    from, to: a time
   * Returns: the last action that has some of it
   */
  during(from: number, to: number): Cause | undefined {
    const covers = (action: Action): boolean =>
      action.start <= to && Math.max(action.end, action.last) >= from;

    return this.live.findLast(covers) ?? this.ended.findLast(covers);
  }

  // What the gesture is, read while it lasts: the board forgets it at the release
  private look(): void {
    const { pressed } = this;

    if (!pressed) {
      return;
    }

    const { action, on, moved } = pressed;
    const doing = this.doing();
    action.objects = Math.max(action.objects, doing.objects);

    if (doing.gesture !== undefined) {
      action.kind = GESTURES[doing.gesture] ?? doing.gesture;
    } else if (moved && action.kind === 'click') {
      action.kind = on === 'press' ? (doing.panned ? 'pan' : doing.draws ? 'draw' : 'drag') : on;
    } else if (action.kind === 'drag' && doing.panned) {
      action.kind = 'pan';
    }
  }

  private repeat(kind: string, at: number, rest: number): void {
    const { now } = this;

    if (now?.kind === kind && !now.closed && at - now.last <= rest) {
      this.event(now, at);
    } else {
      this.begin(kind, at, rest);
    }
  }

  private begin(kind: string, at: number, rest: number): Action {
    if (this.now) {
      this.now.closed = true;
    }

    this.pressed = undefined;
    const action: Action = {
      trace: newId(16),
      id: newId(8),
      kind,
      start: at,
      end: 0,
      last: at,
      rest,
      closed: false,
      objects: 0,
      shown: 0,
      handled: 0,
      asked: 0,
      drawing: 0,
    };
    this.now = action;
    this.live.push(action);
    this.event(action, at);

    return action;
  }

  private event(action: Action, at: number): void {
    action.last = Math.max(action.last, at);

    if (action.asked === 0) {
      action.asked = at;
    }
  }

  // An action over, kept as a span; its wait left out when no frame showed it (the window out of sight)
  private end(action: Action): void {
    const facts: Record<string, Fact> = {
      kind: { word: action.kind },
      objects: { count: action === this.now ? this.doing().objects : action.objects },
      handled_ms: { ms: action.handled },
    };

    if (action.shown > 0) {
      facts['shown_ms'] = { ms: action.shown };
    }

    action.closed = true;
    action.end = Math.max(action.end, action.last);
    this.ended.push(action);

    if (this.ended.length > KEPT) {
      this.ended.shift();
    }

    this.keep({
      trace: action.trace,
      id: action.id,
      name: `action ${action.kind}`,
      start: action.start,
      end: action.end,
      facts,
    });
  }
}
