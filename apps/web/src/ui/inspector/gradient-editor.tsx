// The editor of a gradient (docs/specs/inspector-looks.md, item 2), in a fill's popover: a bar with its
// stops, one a press adds, a drag moves, and Delete or a drag off the bar takes away; then each stop's
// place, colour and opacity, the angle of a linear one, and what turns it round. A drag is shown on
// the bar and given to the board once let go, so it is one step to undo. Fetched when first opened.
import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { MAX_STOPS, MIN_STOPS, type GradientStop } from '@applied/contracts/style-more';
import {
  stopAdded,
  stopMoved,
  stopRemoved,
  turnedRound,
  type Gradient,
} from '../../board/fill-list.js';
import { FILL_ROW } from '../../board/palette-glsl.js';
import { usePaint } from '../colour-picker.js';
import {
  ColourChoices,
  IconButton,
  ICONS,
  MinusIcon,
  NumberField,
  OpacityField,
  paintHex,
  Row,
  Spacer,
} from './controls.js';
import { colourAt, stopCss, stopsCss } from './fill-css.js';
import { TurnRoundIcon } from './look-icons.js';
import { FILLS } from './shared.js';
import './looks.css';

// How far under or over the bar a stop is dragged off it, in pixels
const OFF = 28;

/**
 * GradientEditor
 *
 * Args:    fill: the gradient; set: called with it changed
 * Returns: the bar, the stops one under another, and the angle
 */
export function GradientEditor({
  fill,
  set,
}: {
  fill: Gradient;
  set: (fill: Gradient) => void;
}): ReactElement {
  const bar = useRef<HTMLDivElement>(null);
  const [chosen, setChosen] = useState(0);
  // The stops as a drag has them, `off` while the one dragged is off the bar
  const [draft, setDraft] = useState<{ stops: readonly GradientStop[]; off: boolean }>();
  const stops = draft?.stops ?? fill.stops;
  const at = Math.min(chosen, stops.length - 1);
  const stop = stops[at];
  // The place a press asked a stop at, while its colour is being numbered
  const asked = useRef(0);
  const write = (next: readonly GradientStop[]): void => {
    set({ ...fill, stops: next });
  };
  const add = usePaint(FILL_ROW, (color) => {
    const added = stopAdded(fill.stops, asked.current, color);

    if (added) {
      setChosen(added.index);
      write(added.stops);
    }
  });
  const change = (index: number, part: Partial<GradientStop>): void => {
    write(fill.stops.map((one, i) => (i === index ? { ...one, ...part } : one)));
  };
  const move = (index: number, place: number): void => {
    const moved = stopMoved(fill.stops, index, place);
    setChosen(moved.index);
    write(moved.stops);
  };
  const remove = (index: number): void => {
    const left = stopRemoved(fill.stops, index);

    if (left) {
      setChosen(Math.max(0, index - 1));
      write(left);
    }
  };
  const focusStop = (index: number): void => {
    bar.current?.querySelectorAll<HTMLButtonElement>('.gradient-stop')[index]?.focus();
  };
  const placeOf = (x: number): number => {
    const box = bar.current?.getBoundingClientRect();
    return box && box.width > 0 ? ((x - box.left) / box.width) * 100 : 0;
  };

  const onBar = (event: PointerEvent<HTMLDivElement>): void => {
    if (event.button === 0 && event.target === event.currentTarget && stops.length < MAX_STOPS) {
      asked.current = Math.min(100, Math.max(0, Math.round(placeOf(event.clientX))));
      add.apply(colourAt(fill.stops, asked.current));
    }
  };
  const onStopDown = (event: PointerEvent<HTMLButtonElement>, index: number): void => {
    if (event.button === 0) {
      event.currentTarget.setPointerCapture(event.pointerId);
      // A press in the panel leaves the keyboard on the board: the arrows are for the stop
      event.currentTarget.focus();
      setChosen(index);
      setDraft({ stops: fill.stops, off: false });
    }
  };
  const onStopMove = (event: PointerEvent<HTMLButtonElement>): void => {
    const box = bar.current?.getBoundingClientRect();

    if (draft && box) {
      const moved = stopMoved(draft.stops, at, placeOf(event.clientX));
      const off = event.clientY < box.top - OFF || event.clientY > box.bottom + OFF;
      setChosen(moved.index);
      setDraft({ stops: moved.stops, off: off && moved.stops.length > MIN_STOPS });
    }
  };
  const onStopUp = (): void => {
    setDraft(undefined);

    if (draft) {
      const left = draft.off ? stopRemoved(draft.stops, at) : draft.stops;

      if (left) {
        write(left);
        // The stop may have passed others: the keyboard follows it
        focusStop(Math.min(at, left.length - 1));
      }
    }
  };
  const onStopKey = (event: KeyboardEvent<HTMLButtonElement>, index: number): void => {
    const by = event.shiftKey ? 10 : 1;
    const step =
      event.key === 'ArrowRight' || event.key === 'ArrowUp'
        ? by
        : event.key === 'ArrowLeft' || event.key === 'ArrowDown'
          ? -by
          : 0;

    if (step !== 0) {
      event.preventDefault();
      const place = (fill.stops[index]?.place ?? 0) + step;
      move(index, place);
      // The keyboard follows the stop past the one it crosses
      const to = stopMoved(fill.stops, index, place).index;
      focusStop(to);
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      event.preventDefault();
      remove(index);
      focusStop(Math.max(0, index - 1));
    } else {
      return;
    }

    // Neither the board nor its selection takes them
    event.stopPropagation();
  };

  return (
    <div className="gradient">
      <div
        ref={bar}
        role="group"
        aria-label="Gradient stops"
        className="gradient-bar"
        title={stops.length < MAX_STOPS ? 'Press to add a stop' : undefined}
        style={{ backgroundImage: `linear-gradient(90deg, ${stopsCss(stops)}), var(--checks)` }}
        onPointerDown={onBar}
      >
        {stops.map((one, index) => (
          <button
            // By place in the list: two stops may be alike
            key={index}
            type="button"
            role="slider"
            aria-label={`Stop ${String(index + 1)}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={one.place}
            aria-valuetext={`${String(one.place)} %`}
            aria-current={index === at ? true : undefined}
            title="Drag, or ← →; Delete removes it"
            className="gradient-stop"
            data-off={draft?.off === true && index === at ? '' : undefined}
            style={{
              left: `${String(one.place)}%`,
              backgroundColor: stopCss({ ...one, opacity: 100 }),
            }}
            onPointerDown={(event) => {
              onStopDown(event, index);
            }}
            onPointerMove={onStopMove}
            onPointerUp={onStopUp}
            onPointerCancel={() => {
              setDraft(undefined);
            }}
            onFocus={() => {
              setChosen(index);
            }}
            onKeyDown={(event) => {
              onStopKey(event, index);
            }}
          />
        ))}
      </div>
      {add.error !== undefined && (
        <p role="alert" className="colour-error">
          {add.error}
        </p>
      )}
      {stops.map((one, index) => {
        const name = `Stop ${String(index + 1)}`;

        return (
          <Row key={index} label={name}>
            <span className="gradient-place">
              <NumberField
                label={`${name} place`}
                lead={String(index + 1)}
                value={one.place}
                unit=" %"
                min={0}
                max={100}
                set={(place) => {
                  move(index, place);
                }}
              />
            </span>
            <div className="insp-field insp-colour" data-chosen={index === at ? '' : undefined}>
              <button
                type="button"
                className="insp-swatch"
                aria-label={`${name}: ${paintHex('fill', one.color)}, choose a colour`}
                aria-pressed={index === at}
                title={`${name}: choose a colour`}
                style={{ background: stopCss({ ...one, opacity: 100 }) }}
                onClick={() => {
                  setChosen(index);
                }}
              />
              <span className="insp-hex" aria-hidden="true">
                {paintHex('fill', one.color)}
              </span>
              <span className="insp-grow" />
              <OpacityField
                label={`${name} opacity`}
                value={one.opacity}
                set={(opacity) => {
                  change(index, { opacity });
                }}
              />
            </div>
            <IconButton
              label={`Remove stop ${String(index + 1)}`}
              icon={<MinusIcon />}
              disabled={stops.length <= MIN_STOPS ? 'A gradient has two stops at least' : undefined}
              press={() => {
                remove(index);
              }}
            />
          </Row>
        );
      })}
      <Row>
        {fill.kind === 'linear' ? (
          <NumberField
            label="Gradient angle"
            lead={<ICONS.angle />}
            value={fill.angle}
            unit="°"
            min={-360}
            max={360}
            set={(angle) => {
              set({ ...fill, angle: ((angle % 360) + 360) % 360 });
            }}
          />
        ) : (
          <span className="insp-grow" />
        )}
        <IconButton
          label="Turn the gradient round"
          icon={<TurnRoundIcon />}
          press={() => {
            setChosen(stops.length - 1 - at);
            write(turnedRound(fill.stops));
          }}
        />
        <Spacer />
      </Row>
      {stop && (
        <ColourChoices
          label={`Stop ${String(at + 1)}`}
          field="fill"
          value={stop.color}
          entries={FILLS}
          palette={`Stop ${String(at + 1)} colours`}
          prefix="Fill"
          set={(color) => {
            change(at, { color });
          }}
        />
      )}
    </div>
  );
}
