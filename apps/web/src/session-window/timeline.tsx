// The timeline (docs/specs/session-recorder.md, item 10; design A, second view): the session's lanes under one another,
// zoomed by the wheel, dragged, and driven by the keyboard as well; what is picked is cut in its parts under them. The
// canvas is drawn once a frame at most, outside React.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
} from 'react';
import { byTrace, explain } from '@applied/contracts/session-figures';
import type { Recording } from '@applied/contracts/session-recording';
import { frameParts } from './evidence.js';
import { Dot, PLACE_COLOURS } from './findings.js';
import { IconButton } from './icons.js';
import {
  frameAt,
  lengthOf,
  lowerBound,
  nearestBar,
  nextLate,
  type BarLane,
  type Lanes,
} from './lanes.js';
import type { StretchShown } from './stretch.js';
import {
  laneBoxes,
  paintTimeline,
  sized,
  type LaneName,
  type Picked,
  type Scales,
} from './timeline-paint.js';
import { clock, duration, shortRoute, size } from './words.js';

const LANE_NAMES: Record<LaneName, string> = {
  actions: 'Actions',
  openings: 'Openings',
  frames: 'Frames',
  requests: 'Requests',
  server: 'Server',
  memory: 'Memory',
};
// The lanes a thing can be picked in, from the top: the up and down keys go from one to the next
const PICKED_LANES = ['actions', 'openings', 'frames', 'requests', 'server'] as const;
type PickedLane = (typeof PICKED_LANES)[number];

// A press that moved this far drags; how near a bar or a late frame is still meant
const DRAG_PX = 4;
const NEAR_PX = 10;
const WHEEL_ZOOM = 0.0016;
// Round a late frame gone to
const LATE_ROUND_MS = 2_000;

const isBar = (lane: LaneName): lane is BarLane => lane !== 'frames' && lane !== 'memory';

// What is there, in words: under the pointer, or picked
function saidOf(lanes: Lanes, picked: Picked): { title: string; about: string } {
  if ('row' in picked) {
    const { frames, late, from } = lanes;
    const interval = Number(frames.interval[picked.row]);
    return {
      title: `Frame, ${duration(interval)}`,
      about: `${clock(Number(frames.at[picked.row]) - from, 3)} · ${interval > late ? 'late' : 'in time'}, work ${duration(Number(frames.work[picked.row]))}`,
    };
  }

  const { span, lasts } = picked;
  return {
    title: `${shortRoute(span.name)}, ${duration(lasts)}`,
    about: `${clock(span.start - lanes.from, 3)} · ${span.name}`,
  };
}

/**
 * Timeline
 *
 * Args:    recording; lanes; stretch: what is shown of it; picked, onPick: what is picked; usual: a usual
 *          frame's columns
 * Returns: the timeline
 */
export function Timeline({
  recording,
  lanes,
  stretch,
  picked,
  onPick,
}: {
  recording: Recording;
  lanes: Lanes;
  stretch: StretchShown;
  picked: Picked | undefined;
  onPick: (picked: Picked | undefined) => void;
}): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const span = useRef<HTMLSpanElement>(null);
  const range = useRef<HTMLSpanElement>(null);
  const hover = useRef<HTMLSpanElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const pointer = useRef<{ x: number; y: number }>(undefined);
  const drag = useRef<{ x: number; from: number; to: number; far: boolean }>(undefined);
  const asked = useRef(0);
  const [box, setBox] = useState({ width: 0, height: 0 });
  const [scales, setScales] = useState<Scales>();
  const spoken = useRef('');
  // The lane the keyboard is in
  const [lane, setLane] = useState<PickedLane>('frames');

  const at = useCallback(
    (x: number): number =>
      stretch.value.from + (x / box.width) * (stretch.value.to - stretch.value.from),
    [stretch, box],
  );

  // What is meant at a place of the canvas
  const under = useCallback(
    (x: number, y: number): Picked | undefined => {
      const reach = (NEAR_PX / box.width) * (stretch.value.to - stretch.value.from);
      const where = laneBoxes(box.height).find(
        ({ top, height }) => y >= top - 6 && y <= top + height + 4,
      )?.name;

      if (where === undefined || where === 'memory') {
        return undefined;
      }

      if (!isBar(where)) {
        const row = frameAt(lanes, at(x), reach);
        return row === undefined ? undefined : { row };
      }

      const found = nearestBar(lanes[where], stretch.value, at(x), reach);
      return found && { lane: where, span: found, lasts: lengthOf(found) };
    },
    [lanes, stretch, box, at],
  );

  // The line under the pointer and what is there, in words: apart from the canvas, not drawn again for it
  const point = useCallback(() => {
    const there = pointer.current;

    if (!line.current || !hover.current) {
      return;
    }

    line.current.hidden = there === undefined;

    if (!there) {
      hover.current.textContent = '';
      return;
    }

    line.current.style.transform = `translateX(${String(Math.round(there.x))}px)`;
    const found = under(there.x, there.y);
    const said = found && saidOf(lanes, found);
    hover.current.textContent = said
      ? `${said.title} · ${said.about}`
      : clock(at(there.x) - lanes.from, 3);
  }, [lanes, under, at]);

  const paint = useCallback(() => {
    asked.current = 0;
    const made = canvas.current && box.width > 0 && sized(canvas.current, box.width, box.height);

    if (!made) {
      return;
    }

    const shown = stretch.value;
    const next = paintTimeline(made.to, lanes, {
      stretch: shown,
      ...box,
      ratio: made.ratio,
      picked,
    });
    const words = JSON.stringify(next);

    // The names beside the lanes are React's: told only when they say something else
    if (words !== spoken.current) {
      spoken.current = words;
      setScales(next);
    }

    const length = shown.to - shown.from;
    const digits = length < 20_000 ? 2 : 0;

    if (span.current && range.current) {
      span.current.textContent = duration(length);
      range.current.textContent = `${clock(shown.from - lanes.from, digits)} to ${clock(shown.to - lanes.from, digits)}`;
    }

    point();
  }, [lanes, stretch, box, picked, point]);

  // Once a frame at most, however many events come in it
  const ask = useCallback(() => {
    asked.current ||= requestAnimationFrame(paint);
  }, [paint]);

  useEffect(() => {
    ask();
    const leave = stretch.follow(ask);

    return () => {
      leave();
      cancelAnimationFrame(asked.current);
      asked.current = 0;
    };
  }, [ask, stretch]);

  useEffect(() => {
    const { current } = canvas;
    const room = current?.parentElement;

    if (!current || !room) {
      return undefined;
    }

    const observer = new ResizeObserver(([entry]) => {
      const { width = 0, height = 0 } = entry?.contentRect ?? {};
      setBox({ width: Math.round(width), height: Math.round(height) });
    });
    observer.observe(room);
    // The wheel zooms where the pointer is, as on a board; with Shift, or sideways, it moves. By hand: React's own
    // is passive, and the page would scroll with it
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      const { width, left } = current.getBoundingClientRect();
      const aside = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);

      if (aside) {
        stretch.pan((event.deltaX || event.deltaY) / width);
      } else {
        const { from, to } = stretch.value;
        const point = from + ((event.clientX - left) / width) * (to - from);
        stretch.zoom(Math.exp(event.deltaY * WHEEL_ZOOM), point);
      }
    };
    current.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      observer.disconnect();
      current.removeEventListener('wheel', onWheel);
    };
  }, [stretch]);

  const placeOf = (event: PointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return { x: event.clientX - left, y: event.clientY - top };
  };

  const goLate = (way: 1 | -1): void => {
    const { from, to } = stretch.value;
    const row = nextLate(lanes, (from + to) / 2, way);

    if (row !== undefined) {
      onPick({ row });
      stretch.around(Number(lanes.frames.at[row]), Math.min(LATE_ROUND_MS, to - from));
    }
  };

  // The next thing of the lane, or the first in sight when nothing of it is picked
  const goThing = (where: PickedLane, way: 1 | -1 | 0): void => {
    const { from, to } = stretch.value;
    const middle = (from + to) / 2;
    let next: Picked | undefined;
    let there = middle;

    if (where === 'frames') {
      const row =
        way !== 0 && picked && 'row' in picked
          ? picked.row + way
          : frameAt(lanes, middle, (to - from) / 2);

      if (row !== undefined && row >= 0 && row < lanes.frames.count) {
        next = { row };
        there = Number(lanes.frames.at[row]);
      }
    } else {
      const bars = lanes[where];
      const known = picked && 'lane' in picked && picked.lane === where;
      const place = known
        ? bars.spans.indexOf(picked.span) + way
        : Math.min(lowerBound(bars.start, middle), bars.spans.length - 1);
      const found = bars.spans[place];

      if (found) {
        next = { lane: where, span: found, lasts: lengthOf(found) };
        there = found.start;
      }
    }

    if (next) {
      onPick(next);

      if (there < from || there > to) {
        stretch.around(there, to - from);
      }
    }
  };

  const onKey = (event: KeyboardEvent): void => {
    if (event.ctrlKey || event.metaKey || event.altKey) {
      return;
    }

    const goLane = (way: 1 | -1): void => {
      const next = PICKED_LANES[PICKED_LANES.indexOf(lane) + way];

      if (next) {
        setLane(next);
        goThing(next, 0);
      }
    };
    const act: Record<string, () => void> = {
      ArrowLeft: () => {
        stretch.pan(-0.15);
      },
      ArrowRight: () => {
        stretch.pan(0.15);
      },
      ArrowUp: () => {
        goLane(-1);
      },
      ArrowDown: () => {
        goLane(1);
      },
      ',': () => {
        goThing(lane, -1);
      },
      '.': () => {
        goThing(lane, 1);
      },
    };
    const run = act[event.key];

    if (run) {
      event.preventDefault();
      run();
    }
  };

  // Everywhere in the window: the timeline is what is looked at
  const keys = useRef<(event: globalThis.KeyboardEvent) => void>(undefined);

  // Before the screen shows it: a key pressed at once finds what is shown
  useLayoutEffect(() => {
    keys.current = (event) => {
      if (event.ctrlKey || event.metaKey || event.altKey || isField(event.target)) {
        return;
      }

      const act: Record<string, () => void> = {
        n: () => {
          goLate(1);
        },
        N: () => {
          goLate(-1);
        },
        '+': () => {
          stretch.zoom(0.5);
        },
        '=': () => {
          stretch.zoom(0.5);
        },
        '-': () => {
          stretch.zoom(2);
        },
        Home: () => {
          stretch.show(stretch.whole);
        },
      };
      const run = act[event.key];

      if (run) {
        event.preventDefault();
        run();
      }
    };
  });

  useEffect(() => {
    const onDown = (event: globalThis.KeyboardEvent): void => {
      keys.current?.(event);
    };
    window.addEventListener('keydown', onDown);

    return () => {
      window.removeEventListener('keydown', onDown);
    };
  }, []);

  const boxes = laneBoxes(box.height);
  const upTo = (most: number | undefined): string =>
    most === undefined || most === 0 ? 'none' : `to ${duration(most)}`;
  const about: Record<LaneName, string> = {
    actions: upTo(scales?.actions),
    openings: '',
    frames: `to ${duration(scales?.frames ?? 0)}, late from ${lanes.late.toFixed(1)}`,
    requests: upTo(scales?.requests),
    server: upTo(scales?.server),
    memory:
      scales && scales.page + scales.served > 0
        ? `page ${scales.page > 0 ? size(scales.page) : 'not told'}\nserver ${size(scales.served)}`
        : 'not recorded',
  };

  return (
    <div className="timeline">
      <div className="timeline-bar">
        <span ref={span} className="strong timeline-span" />
        <span ref={range} className="muted timeline-range" />
        <span ref={hover} className="timeline-hover" />
        <IconButton
          icon="back"
          name="The late frame before"
          keys="Shift+N"
          disabled={lanes.lates.length === 0}
          onPress={() => {
            goLate(-1);
          }}
        />
        <IconButton
          icon="next"
          name="The next late frame"
          keys="N"
          disabled={lanes.lates.length === 0}
          onPress={() => {
            goLate(1);
          }}
        />
        <span className="divider" />
        <IconButton
          icon="minus"
          name="Zoom out"
          keys="−"
          onPress={() => {
            stretch.zoom(2);
          }}
        />
        <IconButton
          icon="plus"
          name="Zoom in"
          keys="+"
          onPress={() => {
            stretch.zoom(0.5);
          }}
        />
        <IconButton
          icon="whole"
          name="The whole session"
          keys="Home"
          onPress={() => {
            stretch.show(stretch.whole);
          }}
        />
      </div>
      <div className="lanes">
        <div className="lane-names" aria-hidden="true">
          {boxes.map(({ name, top }) => (
            <div key={name} style={{ top: top + 2 }}>
              <span className="strong small">{LANE_NAMES[name]}</span>
              <span className="muted">{about[name]}</span>
              {name === 'server' && (
                <>
                  <span className="muted lane-legend">
                    <Dot colour={PLACE_COLOURS.Server} />
                    server
                  </span>
                  <span className="muted lane-legend">
                    <Dot colour={PLACE_COLOURS.Database} />
                    database
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
        <div className="lanes-canvas">
          <canvas
            ref={canvas}
            tabIndex={0}
            role="application"
            aria-label="Timeline: left and right move it, + and − zoom it, up and down change lane, comma and full stop go from one thing to the next, N to the next late frame"
            onKeyDown={onKey}
            onPointerDown={(event) => {
              const { from, to } = stretch.value;
              drag.current = { x: event.clientX, from, to, far: false };
              event.currentTarget.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const held = drag.current;
              pointer.current = placeOf(event);

              if (held) {
                const moved = event.clientX - held.x;
                held.far ||= Math.abs(moved) > DRAG_PX;

                if (held.far) {
                  const by = (moved / box.width) * (held.to - held.from);
                  stretch.show({ from: held.from - by, to: held.to - by });
                }
              }

              point();
            }}
            onPointerUp={(event) => {
              const held = drag.current;
              drag.current = undefined;

              if (held && !held.far) {
                const { x, y } = placeOf(event);
                const found = under(x, y);

                if (found) {
                  onPick(found);
                  setLane('row' in found ? 'frames' : found.lane);
                }
              }
            }}
            onPointerCancel={() => {
              drag.current = undefined;
            }}
            onPointerLeave={() => {
              pointer.current = undefined;
              point();
            }}
          />
          <div ref={line} className="pointer-line" hidden />
        </div>
      </div>
      <Cut recording={recording} lanes={lanes} picked={picked} />
    </div>
  );
}

/** Whether the keyboard is in a field, which keeps its letters. */
export const isField = (target: EventTarget | null): boolean =>
  target instanceof HTMLElement &&
  (target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement);

const CUT_SHOWN = 6;

// What is picked, cut in its parts
function Cut({
  recording,
  lanes,
  picked,
}: {
  recording: Recording;
  lanes: Lanes;
  picked: Picked | undefined;
}): ReactElement {
  const traces = useMemo(() => byTrace(recording), [recording]);
  const parts = useMemo(() => {
    if (!picked) {
      return [];
    }

    if ('row' in picked) {
      return frameParts(recording.frames, picked.row, new Map()).map(({ name, took }) => ({
        name,
        took,
      }));
    }

    const { span, lasts } = picked;
    const family = (traces.get(span.trace) ?? []).filter((one) => one.name !== 'long task');

    return explain(recording, span.start, span.start + lasts, [
      ...family,
      ...lanes.tasks(span.start, span.start + lasts),
    ]).parts.map(({ what, ms }) => ({
      name: what.charAt(0).toUpperCase() + what.slice(1),
      took: ms,
    }));
  }, [recording, traces, lanes, picked]);

  if (!picked) {
    return (
      <div className="cut-row muted">
        Press a frame or a bar to see what it is made of. Its height is the time it took.
      </div>
    );
  }

  const said = saidOf(lanes, picked);
  const total = 'row' in picked ? Number(recording.frames.interval[picked.row]) : picked.lasts;

  return (
    <div className="cut-row">
      <div className="cut-what" role="status">
        <div className="strong">{said.title}</div>
        <div className="muted cut" title={said.about}>
          {said.about}
        </div>
      </div>
      {parts.slice(0, CUT_SHOWN).map(({ name, took }, i) => (
        <div key={name} className={i === 0 ? 'cut-part main' : 'cut-part'}>
          <div className="cut-bar">
            <div style={{ width: `${String(Math.min(100, (took / total) * 100))}%` }} />
          </div>
          <div className="cut-took">{duration(took)}</div>
          <div className="muted small cut" title={name}>
            {name}
          </div>
        </div>
      ))}
    </div>
  );
}
