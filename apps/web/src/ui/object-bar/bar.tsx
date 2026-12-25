// The bar beside what is chosen (docs/specs/one-simple-app.md, item 5), the same on every kind of page: three
// to five settings, each a press or a small card, then "All its settings", which opens the panel. What it
// holds is said by who draws it (object-bar.tsx, database-bar.tsx, line-bar.tsx). It is placed by left and top
// and not by a transform, in which the cards, fixed in the window, would be caught.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { Common } from '../../board/inspector-state.js';
import { boardPaints } from '../../board/palette-glsl.js';
import { cssOf } from '../colour-picker.js';
import { keepKeyboard, Popover } from '../inspector/controls.js';
import { Quiet } from '../inspector/settings.js';
import './object-bar.css';

/**
 * BarItem
 *
 * Usage:  one setting of the bar: its name with its key, as its tooltip says it, its face; `press` for what
 *         is done at once, `on` when it is one that holds or not; `card` for the settings it opens
 */
export interface BarItem {
  label: string;
  face: ReactNode;
  press?: (() => void) | undefined;
  on?: boolean;
  danger?: boolean;
  card?: ReactNode;
}

/** A colour, as the dot of its setting's button; row: the palette's its paint is of. */
export const Dot = ({ row, paint }: { row: number; paint: Common<number> }): ReactElement =>
  paint === 'mixed' ? (
    <span className="object-bar-dot mixed" />
  ) : (
    <span className="object-bar-dot" style={{ background: cssOf(boardPaints.rgba(row, paint)) }} />
  );

const DOTS = (
  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16">
    <path
      d="M3.5 8h.01M8 8h.01M12.5 8h.01"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

/**
 * Bar
 *
 * Args:    items: its settings; onSettings: "All its settings" pressed; place: called before each frame is
 *          painted with the bar, to put it where it goes, left out for one that its place in the page holds
 * Returns: the bar, and the card open
 */
export function Bar({
  items,
  onSettings,
  place,
}: {
  items: readonly BarItem[];
  onSettings: () => void;
  place?: ((bar: HTMLElement) => void) | undefined;
}): ReactElement {
  const bar = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ label: string; anchor: HTMLElement } | undefined>(undefined);
  const card = items.find(({ label }) => label === open?.label)?.card;

  // The view may move at any time: placed again at each frame, as the other layers over the board are
  useEffect(() => {
    if (!place) {
      return undefined;
    }

    let frame = 0;
    const follow = (): void => {
      if (bar.current) {
        place(bar.current);
      }

      frame = requestAnimationFrame(follow);
    };
    follow();
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [place]);

  return (
    <div
      ref={bar}
      role="toolbar"
      aria-label="This object"
      className={place ? 'object-bar over-board' : 'object-bar'}
      onMouseDown={keepKeyboard}
    >
      {items.map(({ label, face, press, on, danger, card: opens }) => (
        <button
          key={label}
          type="button"
          className={danger ? 'object-bar-button danger' : 'object-bar-button'}
          aria-label={label}
          title={label}
          aria-pressed={on}
          aria-haspopup={opens ? 'dialog' : undefined}
          aria-expanded={opens ? open?.label === label : undefined}
          onClick={(event) => {
            const anchor = event.currentTarget;
            setOpen(opens && open?.label !== label ? { label, anchor } : undefined);
            press?.();
          }}
        >
          {face}
        </button>
      ))}
      {items.length > 0 && <span className="object-bar-parting" />}
      <button
        type="button"
        className="object-bar-button"
        aria-label="All its settings (Ctrl+I)"
        title="All its settings (Ctrl+I)"
        onClick={onSettings}
      >
        {DOTS}
      </button>
      {open && card && (
        <Popover
          anchor={open.anchor}
          label={open.label}
          className="insp-popover object-bar-card"
          side="left"
          onClose={() => {
            setOpen(undefined);
          }}
        >
          <Quiet>{card}</Quiet>
        </Popover>
      )}
    </div>
  );
}
