// A surface entered (docs/specs/plots-and-algebra.md, item 15c): a drag turns it, the wheel changes the range of x and of
// y, which the server samples again, and the place under the pointer is read beside it, with the two cuts that go through
// it. Its turn is in the first characters of its block's text: while it is turned the page writes them again there, so
// that the board, its words and what is here follow alike, and nothing is asked of the server. What is shown is kept with
// the block when it is left, one step of the history.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
} from 'react';
import { SURFACE_TURN, turnedSurface } from '@applied/contracts/surface';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import type { PlotEnds, PlotSight } from '../../api/lines.js';
import { trialsOf } from '../../board/block-trials.js';
import type { BlockDesk } from '../../board/blocks.js';
import { pointSurface } from '../../board/board-surfaces.js';
import { inputOf } from '../../board/lines.js';
import { areaIn } from '../../board/plot-area.js';
import { zoomedView } from '../../board/plot-view.js';
import { meshesOf, placeUnder, placeWords, type SurfacePlace } from '../../board/surface-mesh.js';
import {
  frameOf,
  homeward,
  placeAt,
  RAMPS,
  ringOf,
  surfaceIn,
  tiltHeld,
  turnedBy,
} from '../../board/surfaces.js';

// A wheel's notch shows about a seventh more or less, as a plot's; a key a fifth, or turns by this much, in radians
const WHEEL = 0.0014;
const LINE_PX = 16;
const KEY_ZOOM = 0.8;
const KEY_TURN = 0.13;
const KEY_TILT = 0.1;
// How long it takes to turn back to where it stood
const HOME_MS = 260;

const ARROWS: Readonly<Record<string, readonly [number, number]>> = {
  ArrowLeft: [-KEY_TURN, 0],
  ArrowRight: [KEY_TURN, 0],
  ArrowUp: [0, -KEY_TILT],
  ArrowDown: [0, KEY_TILT],
};

// About how wide a letter of what is read is, and the room around it, in CSS pixels
const LETTER_PX = 6.4;
const VALUE_PX = 30;

const percent = (share: number): string => `${String(share * 100)}%`;

// A block's text, its surface turned so
function turnedText(text: string, turn: number, tilt: number, entered: boolean): string {
  const at = text.indexOf(PLOT_MARK) + 1;
  return text.slice(0, at) + turnedSurface(text.slice(at), turn, tilt, entered);
}

const isWhole = (view: PlotSight | undefined): view is PlotEnds | [...PlotEnds, number, number] =>
  view !== undefined && view[0] !== null;

/**
 * SurfaceEntry
 *
 * Args:    desk: the board's blocks; brick: the key of the block entered
 * Returns: what is over its surface, placed in the block's box by its layer (block-layer.tsx)
 */
export function SurfaceEntry({
  desk,
  brick,
}: {
  desk: BlockDesk;
  brick: string;
}): ReactElement | null {
  const over = useRef<HTMLDivElement>(null);
  // Drawn again at each turn and each answer: what is shown is read from the block's text
  const [, setTimes] = useState(0);
  const [reading, setReading] = useState<
    (SurfacePlace & { said: string; left: boolean }) | undefined
  >(undefined);
  const [moved, setMoved] = useState(false);
  const [dragging, setDragging] = useState(false);
  // How it is turned, and the range the hand gave it, when it did
  const turn = useRef<[number, number]>([...SURFACE_TURN]);
  const range = useRef<PlotEnds | undefined>(undefined);
  const changed = useRef({ turn: false, range: false });
  const pointer = useRef<{ x: number; y: number } | undefined>(undefined);
  const drag = useRef<{ x: number; y: number; turn: [number, number] } | undefined>(undefined);
  const homing = useRef(0);
  const fields = desk.host.fieldsOf(brick);
  const line = desk.of(brick)?.line;
  const seen = fields && surfaceIn(fields.text);

  // The place under the pointer, read again when what is under it moved
  const read = useCallback((): void => {
    const shown = desk.host.fieldsOf(brick);
    const now = shown && surfaceIn(shown.text);
    const at = pointer.current;
    let place: SurfacePlace | undefined;

    if (now && at && !drag.current) {
      const area = areaIn(shown);
      const frame = frameOf(now, area.width, area.height);
      place = placeUnder(meshesFor(now.surface), frame, at.x * area.width, at.y * area.height);
    }

    if (now && place) {
      const said = placeWords(now, place);
      const wide = said.length * LETTER_PX + VALUE_PX;
      const room = over.current?.offsetWidth ?? Infinity;
      const x = at?.x ?? 0;
      // Past the right side, unless there is still less room on the left
      setReading({ ...place, said, left: x > 0.5 && x * room + wide > room });
    } else {
      setReading(undefined);
    }

    pointSurface(place);
  }, [brick, desk]);

  // The block's text turned as the hand left it
  const draw = useCallback((): void => {
    const text = desk.host.fieldsOf(brick)?.text;

    if (text !== undefined && surfaceIn(text)) {
      trialsOf(desk).draw(brick, turnedText(text, ...turn.current, true));
      setTimes((times) => times + 1);
    }
  }, [brick, desk]);

  const turnTo = (next: [number, number]): void => {
    turn.current = next;
    changed.current.turn = true;
    setMoved(true);
    draw();
  };

  // What is to be kept: the range and the turn, those of the block when the hand changed the other one alone
  const kept = (): PlotSight | null => {
    const was = line?.view;
    const ends = range.current ?? (isWhole(was) ? was : undefined);
    const turned = changed.current.turn || was?.length === 6;

    if (!turned) {
      return ends ? [ends[0], ends[1], ends[2], ends[3]] : null;
    }

    const [left = null, right = null, bottom = null, top = null] = ends ?? [];
    return [left, right, bottom, top, ...turn.current];
  };

  const zoom = (times: number): void => {
    const now = range.current ?? line?.result?.view;

    if (!line || !now) {
      return;
    }

    // Around the place pointed at, or the middle
    const [across, up] = reading?.spot ?? [0.5, 0.5];
    const next = zoomedView(now, across, up, times);

    if (next !== now) {
      range.current = [...next];
      changed.current.range = true;
      setMoved(true);
      trialsOf(desk).attempt(
        [{ id: line.id, input: inputOf(line), view: [...next, ...turn.current] }],
        true,
        () => {
          setTimes((count) => count + 1);
          read();
        },
        (key, text) =>
          desk.idOf(key) === desk.idOf(brick) && surfaceIn(text)
            ? turnedText(text, ...turn.current, true)
            : text,
      );
    }
  };

  // What is shown kept, or given up; `leaving` for the last time
  const end = (keep: boolean, leaving: boolean): void => {
    cancelAnimationFrame(homing.current);
    const { current: change } = changed;
    const view = keep && (change.turn || change.range) ? kept() : undefined;
    changed.current = { turn: false, range: false };
    range.current = undefined;
    const text = desk.host.fieldsOf(brick)?.text;

    // At rest again at once, before the server answers
    if (leaving && text !== undefined && surfaceIn(text)) {
      trialsOf(desk).draw(brick, turnedText(text, ...turn.current, false));
    }

    void trialsOf(desk)
      .settle(view !== undefined && desk.set([{ key: brick, change: { view } }]))
      .then(() => {
        if (!leaving && desk.entered === brick) {
          stand();
        }
      });
  };

  // As its block says it is turned, entered
  const stand = useCallback((): void => {
    const now = surfaceIn(desk.host.fieldsOf(brick)?.text ?? '');

    if (now) {
      turn.current = [now.turn, now.tilt];
      draw();
    }
  }, [brick, desk, draw]);

  // The server's own text, written while the block is entered (a view kept, an undo), says it is at rest
  const atRest = seen !== undefined && !seen.entered;
  useLayoutEffect(() => {
    if (atRest && desk.entered === brick) {
      stand();
    }
  }, [atRest, brick, desk, stand]);

  const latest = useRef({ zoom, end });
  useEffect(() => {
    latest.current = { zoom, end };
  });

  useEffect(() => {
    const element = over.current;

    if (!element) {
      return undefined;
    }

    stand();
    // The board had the keyboard: it is given back, or its keys would do nothing until it is pressed
    const before = document.activeElement;
    element.focus({ preventScroll: true });
    const onWheel = (event: WheelEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const by = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE ? LINE_PX : 1);
      latest.current.zoom(Math.exp(by * WHEEL));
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
      pointSurface(undefined);
      latest.current.end(true, true);
      const { activeElement } = document;

      if (
        before instanceof HTMLElement &&
        (activeElement === null || activeElement === document.body)
      ) {
        before.focus({ preventScroll: true });
      }
    };
  }, [desk, stand]);

  if (!fields || !line || !seen) {
    return null;
  }

  // Back to where it stands by itself, the shorter way round, then its own range
  const reset = (): void => {
    const from = turn.current;
    const start = performance.now();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    pointer.current = undefined;
    read();
    cancelAnimationFrame(homing.current);
    const step = (time: number): void => {
      const share = still ? 1 : Math.min(Math.max((time - start) / HOME_MS, 0), 1);
      turn.current = homeward(from, SURFACE_TURN, share);
      draw();

      if (share < 1) {
        homing.current = requestAnimationFrame(step);
        return;
      }

      setMoved(false);
      const { current: change } = changed;
      changed.current = { turn: false, range: false };
      range.current = undefined;

      if (line.view !== undefined || change.range || change.turn) {
        void trialsOf(desk)
          .settle(line.view !== undefined && desk.set([{ key: brick, change: { view: null } }]))
          .then(() => {
            if (desk.entered === brick) {
              stand();
            }
          });
      }
    };

    homing.current = requestAnimationFrame(step);
    over.current?.focus({ preventScroll: true });
  };

  const area = areaIn(fields);
  const frame = frameOf(seen, area.width, area.height);
  const ring = ringOf(frame);
  const spot = [0, 0, 0];

  if (reading) {
    placeAt(frame, ...reading.spot, spot);
  }

  const [spotX = 0, spotY = 0] = spot;
  const ramp = RAMPS[(seen.surface.parts[reading?.part ?? 0]?.color ?? 0) % RAMPS.length];

  return (
    <div
      ref={over}
      className="plot-entry surface-entry"
      role="application"
      aria-label="Surface: a drag or an arrow key turns it, the wheel changes its range, Escape leaves"
      tabIndex={-1}
      style={{
        left: percent(area.x / fields.width),
        top: percent(area.y / fields.height),
        width: percent(area.width / fields.width),
        height: percent(area.height / fields.height),
      }}
      onPointerDown={(event) => {
        if (event.button === 0) {
          cancelAnimationFrame(homing.current);
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, turn: turn.current };
          setDragging(true);
          read();
        }
      }}
      onPointerMove={(event) => {
        const { offsetX, offsetY } = event.nativeEvent;
        const { offsetWidth, offsetHeight } = event.currentTarget;
        pointer.current = { x: offsetX / offsetWidth, y: offsetY / offsetHeight };
        const { current: start } = drag;

        if (start) {
          const angle = -fields.angle * 2 * Math.PI;
          const [dx, dy] = [event.clientX - start.x, event.clientY - start.y];
          turnTo(
            turnedBy(
              ...start.turn,
              dx * Math.cos(angle) - dy * Math.sin(angle),
              dx * Math.sin(angle) + dy * Math.cos(angle),
            ),
          );
        } else {
          read();
        }
      }}
      onPointerUp={() => {
        drag.current = undefined;
        setDragging(false);
        read();
      }}
      onPointerCancel={() => {
        drag.current = undefined;
        setDragging(false);
      }}
      onPointerLeave={() => {
        pointer.current = undefined;
        read();
      }}
      onKeyDown={(event) => {
        const undo = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z';
        const by = ARROWS[event.key];

        if (undo && moved) {
          end(false, false);
          setMoved(false);
        } else if (event.key === 'Escape') {
          desk.leave();
        } else if (by) {
          const [round, tilt] = turn.current;
          turnTo([round + by[0], tiltHeld(tilt + by[1])]);
          read();
        } else if (event.key === '+' || event.key === '=') {
          zoom(KEY_ZOOM);
        } else if (event.key === '-') {
          zoom(1 / KEY_ZOOM);
        } else {
          return;
        }

        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <svg
        className="surface-ring"
        data-held={dragging ? '' : undefined}
        viewBox={`0 0 ${String(area.width)} ${String(area.height)}`}
        aria-hidden="true"
      >
        <path d={ring.line} />
        <path d={ring.heads} data-heads="" />
      </svg>
      {reading && (
        <>
          <span
            className="plot-entry-dot surface-dot"
            style={{
              left: percent(spotX / area.width),
              top: percent(spotY / area.height),
              background: `rgb(${ramp?.[2]?.join(' ') ?? ''})`,
            }}
          />
          <output
            className="plot-entry-value surface-value"
            data-side={reading.left ? 'left' : 'right'}
            style={{
              left: percent(spotX / area.width),
              top: percent(Math.max(spotY / area.height, 0.08)),
            }}
          >
            {reading.said}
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
          onClick={reset}
        >
          Reset the view
        </button>
      )}
    </div>
  );
}

// The triangles of the surface entered, made once however it is turned
let made:
  { surface: Parameters<typeof meshesOf>[0]; meshes: ReturnType<typeof meshesOf> } | undefined;

function meshesFor(surface: Parameters<typeof meshesOf>[0]): ReturnType<typeof meshesOf> {
  if (made?.surface !== surface) {
    made = { surface, meshes: meshesOf(surface) };
  }

  return made.meshes;
}
