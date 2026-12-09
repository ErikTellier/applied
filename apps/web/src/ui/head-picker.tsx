// The inspector's arrow controls (docs/specs/arrow-heads-and-curves.md, Key functionality 6): a
// head's icon drawn from the same shapes as the shader's (arrow-heads.ts), the routes' icons, and
// the head picker: a button showing an end's head and its name, opening a grid of the fourteen
// heads in their groups; the arrows move in the grid, Enter or a click chooses, Escape closes.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type SVGProps,
} from 'react';
import { HEAD_BACK, HEAD_GROUPS, HEAD_NAMES, headShapes } from '../board/arrow-heads.js';
import type { Common } from '../board/inspector-state.js';

// The icon's tip, at the right: a head drawn pointing out of its line, to the right
const TIP_X = 40;
const MID_Y = 10;

/**
 * HeadIcon
 *
 * Args:    head: a head's kind
 * Returns: the head at the end of a short line, pointing right, 44 × 20, in the current colour
 */
export function HeadIcon({ head }: { head: number }): ReactElement {
  const x = (u: number): number => TIP_X - u;
  const y = (v: number): number => MID_Y + v;
  // A shape's points, u then v, as an SVG list "x,y x,y…"
  const points = (values: readonly number[]): string => {
    const pairs: string[] = [];

    for (let i = 0; i + 1 < values.length; i += 2) {
      pairs.push(`${String(x(values[i] ?? 0))},${String(y(values[i + 1] ?? 0))}`);
    }

    return pairs.join(' ');
  };

  return (
    <svg
      width="44"
      height="20"
      viewBox="0 0 44 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      aria-hidden="true"
    >
      <line x1="2" y1={MID_Y} x2={x(HEAD_BACK[head] ?? 0)} y2={MID_Y} />
      {headShapes(head).map((shape, i) =>
        shape.kind === 'circle' ? (
          <circle
            key={i}
            cx={x(shape.u)}
            cy={MID_Y}
            r={shape.radius - (shape.filled ? 0 : 0.75)}
            fill={shape.filled ? 'currentColor' : 'none'}
            stroke={shape.filled ? 'none' : 'currentColor'}
          />
        ) : shape.kind === 'polygon' ? (
          <polygon
            key={i}
            points={points(shape.points)}
            fill={shape.filled ? 'currentColor' : 'none'}
            stroke={shape.filled ? 'none' : 'currentColor'}
            strokeLinejoin="miter"
          />
        ) : (
          <polyline key={i} points={points(shape.points)} strokeLinejoin="miter" />
        ),
      )}
    </svg>
  );
}

// A route's icon, 18 × 18
const routeIcon = (path: string) =>
  function RouteIcon(props: SVGProps<SVGSVGElement>): ReactElement {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 18 18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        {...props}
      >
        <path d={path} />
      </svg>
    );
  };

/** The routes' icons: an elbow, a straight line, a curve. */
export const ElbowIcon = routeIcon('M3 14 H9 V4 H15');
export const StraightIcon = routeIcon('M3 15 L15 3');
export const CurvedIcon = routeIcon('M3 14 C9 14 9 4 15 4');

// The grid's heads in order, and its columns
const ORDER = HEAD_GROUPS.flatMap((group) => group.heads);
const COLUMNS = 5;

/**
 * HeadPicker
 *
 * Args:
 *   - label:    the end's name ("Start", "End")
 *   - value:    its head, or 'mixed'
 *   - onChoose: called with the head chosen
 *
 * Returns: the picker: its button, and its grid while open
 */
export function HeadPicker({
  label,
  value,
  onChoose,
}: {
  label: string;
  value: Common<number>;
  onChoose: (head: number) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const [focus, setFocus] = useState(0);
  const grid = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = value === 'mixed' ? 'Mixed' : (HEAD_NAMES[value] ?? '');

  // Open, the keyboard goes to the head chosen (or the first)
  useEffect(() => {
    if (open) {
      grid.current?.querySelectorAll('button')[focus]?.focus();
    }
  }, [open, focus]);

  const close = (): void => {
    setOpen(false);
    button.current?.focus();
  };
  const choose = (head: number): void => {
    onChoose(head);
    close();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const step =
      event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowLeft'
          ? -1
          : event.key === 'ArrowDown'
            ? COLUMNS
            : event.key === 'ArrowUp'
              ? -COLUMNS
              : 0;

    if (event.key === 'Escape') {
      // The picker closes; the inspector keeps the keyboard
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (step !== 0) {
      event.preventDefault();
      setFocus(Math.min(Math.max(focus + step, 0), ORDER.length - 1));
    }
  };

  return (
    <div className="head-picker">
      <button
        ref={button}
        type="button"
        className="head-picker-button"
        aria-label={`${label} head: ${name}`}
        aria-haspopup="true"
        aria-expanded={open}
        title={`${label} head`}
        onClick={() => {
          setFocus(Math.max(0, ORDER.indexOf(value === 'mixed' ? -1 : value)));
          setOpen(!open);
        }}
      >
        {value === 'mixed' ? <span className="head-picker-mixed" /> : <HeadIcon head={value} />}
        <span>{name}</span>
      </button>
      {open && (
        <div
          ref={grid}
          role="group"
          aria-label={`${label} heads`}
          className="head-picker-grid"
          onKeyDown={onKeyDown}
        >
          {HEAD_GROUPS.map((group) => (
            <div key={group.name || 'none'} className="head-picker-group">
              {group.name !== '' && <h4>{group.name}</h4>}
              <div className="head-picker-heads">
                {group.heads.map((head) => {
                  const index = ORDER.indexOf(head);

                  return (
                    <button
                      key={head}
                      type="button"
                      aria-label={HEAD_NAMES[head]}
                      aria-pressed={value === head}
                      title={HEAD_NAMES[head]}
                      tabIndex={index === focus ? 0 : -1}
                      onFocus={() => {
                        setFocus(index);
                      }}
                      onClick={() => {
                        choose(head);
                      }}
                    >
                      <HeadIcon head={head} />
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
