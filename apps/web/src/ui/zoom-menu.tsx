// The zoom menu (docs/specs/zoom-menu.md, the design's canvas "Menu de zoom"): at the window's
// bottom right, a pill showing the zoom in percent; pressed, a menu above it with − the percent +,
// the Hand, "Zoom to fit", "Zoom to selection", "Zoom to 100%" and "Hide interface", each
// with its shortcut. The menu itself is zoom-menu-card.tsx, fetched apart; the engine only gets the
// commands.
import { useCallback, useRef, useState, type ReactElement } from 'react';
import { ChevronIcon } from './icons.js';
import { loadedOnce } from './loaded.js';

const card = loadedOnce(() => import('./zoom-menu-card.js').then((module) => module.ZoomMenuCard));

/** The menu's card fetched, once the board is shown: it is then drawn at once. */
export const loadZoomMenu = card.load;

/**
 * ZoomMenuProps
 *
 * Usage:  what the zoom menu shows, and the commands it gives.
 * Fields:
 *   - zoom:         the view's zoom, in percent, rounded
 *   - hand:         whether the Hand tool is the active one
 *   - hasSelection: whether some bricks are selected ("Zoom to selection" inert otherwise)
 *   - uiHidden:     whether the interface is hidden
 *   - onStep:       zoom out (-1) or in (+1) a step
 *   - onZoomTo:     the zoom set to a scale
 *   - onHand, onFitAll, onFitSelection, onToggleUi: the menu's items
 *   - onDone:       the keyboard given back to the board, once the menu is closed by an action
 */
export interface ZoomMenuProps {
  zoom: number;
  hand: boolean;
  hasSelection: boolean;
  uiHidden: boolean;
  onStep: (direction: -1 | 1) => void;
  onZoomTo: (scale: number) => void;
  onHand: () => void;
  onFitAll: () => void;
  onFitSelection: () => void;
  onToggleUi: () => void;
  onDone: () => void;
}

/**
 * ZoomMenu
 *
 * Args:    the props above
 * Returns: the pill, and the menu while it is open
 */
export function ZoomMenu(props: ZoomMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const close = useCallback((toPill = false): void => {
    setOpen(false);

    if (toPill) {
      pill.current?.focus();
    }
  }, []);

  return (
    <div className="zoom-menu" ref={root}>
      {open && <card.Slot {...props} root={root} close={close} />}
      <button
        type="button"
        className="zoom-percent"
        ref={pill}
        aria-label={`Zoom ${String(props.zoom)}%, menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Zoom"
        onClick={() => {
          setOpen(!open);
        }}
      >
        {props.zoom}%
        <ChevronIcon up={open} />
      </button>
    </div>
  );
}
