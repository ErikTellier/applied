// A plot entered (docs/specs/plots-and-algebra.md, item 14): over its curves, the wheel zooms its axes, a drag pans
// them, and the value of the curve under the pointer is read beside it. The server samples the curves at each move
// (a trial, as a slider's); what is shown is kept with the block when it is left, one step of the history.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import type { BlockDesk } from '../../board/blocks.js';
import { trialsOf } from '../../board/block-trials.js';
import { inputOf } from '../../board/lines.js';
import {
  areaIn,
  pannedView,
  plotSeen,
  readingAt,
  viewSeen,
  zoomedView,
  type PlotReading,
  type PlotView,
} from '../../board/plot-view.js';

// A wheel's notch shows about a seventh more or less; a key a fifth, or moves by a tenth
const WHEEL = 0.0014;
const KEY_ZOOM = 0.8;
const KEY_PAN = 0.1;
// A wheel that counts in lines
const LINE_PX = 16;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [KEY_PAN, 0],
  ArrowRight: [-KEY_PAN, 0],
  ArrowUp: [0, -KEY_PAN],
  ArrowDown: [0, KEY_PAN],
};

const percent = (share: number): string => `${String(share * 100)}%`;

/**
 * PlotEntry
 *
 * Args:    desk: the board's blocks; brick: the key of the block entered
 * Returns: the surface over its curves, placed in the block's box by its layer (block-layer.tsx)
 */
export function PlotEntry({
  desk,
  brick,
}: {
  desk: BlockDesk;
  brick: string;
}): ReactElement | null {
  const surface = useRef<HTMLDivElement>(null);
  const [reading, setReading] = useState<PlotReading | undefined>(undefined);
  const [moved, setMoved] = useState(false);
  // What is shown now when it is not what is kept, and where the pointer and the drag's start are
  const view = useRef<PlotView | undefined>(undefined);
  const pointer = useRef<{ across: number; up: number } | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; view: PlotView } | undefined>(undefined);
  const fields = desk.host.fieldsOf(brick);
  const line = desk.of(brick)?.line;

  const read = (): void => {
    const shown = desk.host.fieldsOf(brick);
    const plot = shown && plotSeen(shown);
    const at = pointer.current;
    setReading(plot && at && !drag.current ? readingAt(plot, at.across, at.up) : undefined);
  };

  // What is shown: what the hand made of it, or the part of the server's its block has room for
  const current = (): PlotView | undefined => {
    const whole = line?.result?.view;
    return view.current ?? (whole && fields ? viewSeen(fields, whole) : whole);
  };

  const show = (change: (view: PlotView) => PlotView): void => {
    const now = current();

    if (!line || !now) {
      return;
    }

    const next = change(now);

    if (next !== now) {
      view.current = next;
      setMoved(true);
      trialsOf(desk).attempt([{ id: line.id, input: inputOf(line), view: [...next] }], true, read);
    }
  };

  // What is shown kept, or given up
  const end = (keep: boolean): void => {
    const { current: last } = view;
    view.current = undefined;

    if (last) {
      void trialsOf(desk).settle(keep && desk.set([{ key: brick, change: { view: [...last] } }]));
    }
  };

  // The latest of them, for what is listened to once
  const now = useRef({ show, end });
  useEffect(() => {
    now.current = { show, end };
  });

  useEffect(() => {
    const element = surface.current;

    if (!element) {
      return undefined;
    }

    // The board had the keyboard: it is given back, or its keys would do nothing until it is pressed
    const before = document.activeElement;
    element.focus({ preventScroll: true });
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const { across, up } = pointer.current ?? { across: 0.5, up: 0.5 };
      const by = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : 1);
      now.current.show((view) => zoomedView(view, across, up, Math.exp(by * WHEEL)));
    };
    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof Node && element.contains(event.target))) {
        desk.leave();
      }
    };
    // React listens to the wheel without a say over the page's own
    element.addEventListener('wheel', onWheel, { passive: false });
    window.addEventListener('pointerdown', onPress, true);
    return () => {
      element.removeEventListener('wheel', onWheel);
      window.removeEventListener('pointerdown', onPress, true);
      now.current.end(true);
      const { activeElement } = document;

      if (
        before instanceof HTMLElement &&
        (activeElement === null || activeElement === document.body)
      ) {
        before.focus({ preventScroll: true });
      }
    };
  }, [desk]);

  if (!fields || !line) {
    return null;
  }

  const area = areaIn(fields);
  // Where a pointer is over the surface, turned with its block or not
  const place = (event: React.PointerEvent<HTMLDivElement>): { across: number; up: number } => {
    const { offsetX, offsetY } = event.nativeEvent;
    const { offsetWidth, offsetHeight } = event.currentTarget;
    return { across: offsetX / offsetWidth, up: 1 - offsetY / offsetHeight };
  };

  return (
    <div
      ref={surface}
      className="plot-entry"
      role="application"
      aria-label="Plot: the wheel zooms, a drag pans, Escape leaves"
      tabIndex={-1}
      style={{
        left: percent(area.x / fields.width),
        top: percent(area.y / fields.height),
        width: percent(area.width / fields.width),
        height: percent(area.height / fields.height),
      }}
      onPointerDown={(event) => {
        const from = current();

        if (event.button === 0 && from) {
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, view: from };
          setReading(undefined);
        }
      }}
      onPointerMove={(event) => {
        pointer.current = place(event);
        const { current: start } = drag;

        if (start) {
          const { offsetWidth, offsetHeight } = event.currentTarget;
          const turn = -fields.angle * 2 * Math.PI;
          const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
          const across = (dx * Math.cos(turn) - dy * Math.sin(turn)) / offsetWidth;
          const down = (dx * Math.sin(turn) + dy * Math.cos(turn)) / offsetHeight;
          show(() => pannedView(start.view, across, -down));
        } else {
          read();
        }
      }}
      onPointerUp={() => {
        drag.current = undefined;
        read();
      }}
      onPointerCancel={() => {
        drag.current = undefined;
      }}
      onPointerLeave={() => {
        pointer.current = undefined;
        setReading(undefined);
      }}
      onKeyDown={(event) => {
        const undo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z';
        const by = ARROWS[event.key];

        if (undo && view.current) {
          end(false);
          setMoved(false);
        } else if (event.key === 'Escape') {
          desk.leave();
        } else if (by) {
          show((view) => pannedView(view, ...by));
        } else if (event.key === '+' || event.key === '=') {
          show((view) => zoomedView(view, 0.5, 0.5, KEY_ZOOM));
        } else if (event.key === '-') {
          show((view) => zoomedView(view, 0.5, 0.5, 1 / KEY_ZOOM));
        } else {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
      }}
    >
      {reading && (
        <>
          <span className="plot-entry-line" style={{ left: percent(reading.across) }} />
          <span
            className="plot-entry-dot"
            style={{
              left: percent(reading.across),
              bottom: percent(reading.up),
              background: hex(reading.color),
            }}
          />
          <output
            className="plot-entry-value"
            data-side={reading.across > 0.6 ? 'left' : 'right'}
            data-under={reading.up > 0.8 ? '' : undefined}
            style={{ left: percent(reading.across), bottom: percent(reading.up) }}
          >
            {reading.text}
          </output>
        </>
      )}
      {(moved || line.view !== undefined) && (
        <button
          type="button"
          className="plot-entry-reset"
          onPointerDown={(event) => {
            event.stopPropagation();
          }}
          onPointerMove={(event) => {
            event.stopPropagation();
          }}
          onClick={() => {
            end(false);
            setMoved(false);

            if (line.view !== undefined) {
              void desk.set([{ key: brick, change: { view: null } }]);
            }

            surface.current?.focus({ preventScroll: true });
          }}
        >
          Reset the view
        </button>
      )}
    </div>
  );
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;
