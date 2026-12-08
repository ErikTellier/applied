// The zoom menu (docs/specs/zoom-menu.md, the design's canvas "Menu de zoom"): at the window's
// bottom right, a pill showing the zoom in percent; pressed, a menu above it with − the percent +,
// the Hand, "Tout voir", "Zoom sur la sélection", "Zoom à 100 %" and "Masquer l'interface", each
// with its shortcut. Its open state and the field's text are the component's own: the engine only
// gets the commands.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  CheckIcon,
  ChevronIcon,
  FitIcon,
  FitSelectionIcon,
  HandIcon,
  HideIcon,
  ShowIcon,
  ZoomActualIcon,
} from './icons.js';
import { parseZoomPercent } from '../board/shell-store.js';

/**
 * ZoomMenuProps
 *
 * Usage:  what the zoom menu shows, and the commands it gives.
 * Fields:
 *   - zoom:         the view's zoom, in percent, rounded
 *   - hand:         whether the Hand tool is the active one
 *   - hasSelection: whether some bricks are selected ("Zoom sur la sélection" inert otherwise)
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

// The menu's elements the arrows move between, in order, those inert left out
const FOCUSABLE = '[data-zoom-focus]:not([aria-disabled="true"])';

/**
 * ZoomMenu
 *
 * Args:    the props above
 * Returns: the pill, and the menu while it is open
 */
export function ZoomMenu(props: ZoomMenuProps): ReactElement {
  const [open, setOpen] = useState(false);
  // The field's text while it is edited; the zoom shown otherwise
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const pill = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  // Opened, the focus on the first item; a press outside the menu and the pill closes it
  useEffect(() => {
    if (!open) {
      return undefined;
    }

    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();

    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) {
        setOpen(false);
        setDraft(undefined);
      }
    };

    window.addEventListener('pointerdown', onPress, true);

    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [open]);

  const close = (): void => {
    setOpen(false);
    setDraft(undefined);
  };

  // An item chosen: done, the menu closed, the keyboard back to the board
  const choose = (act: () => void) => () => {
    act();
    close();
    props.onDone();
  };

  const onMenuKey = (event: KeyboardEvent<HTMLDivElement>): void => {
    const inField = event.target instanceof HTMLInputElement;

    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      pill.current?.focus();
      return;
    }

    const items = [...(menu.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    let next: number | undefined;

    if (event.key === 'ArrowDown') {
      next = (at + 1) % items.length;
    } else if (event.key === 'ArrowUp') {
      next = (at - 1 + items.length) % items.length;
    } else if (event.key === 'Home' && !inField) {
      next = 0;
    } else if (event.key === 'End' && !inField) {
      next = items.length - 1;
    }

    if (next !== undefined) {
      event.preventDefault();
      items[next]?.focus();
    }
  };

  const onFieldKey = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter') {
      return;
    }

    event.preventDefault();
    const scale = parseZoomPercent(event.currentTarget.value);

    if (scale !== undefined) {
      props.onZoomTo(scale);
    }

    // The zoom reached (within the limits) shown, the field keeping the focus: typing again
    // edits it from there
    setDraft(undefined);
  };

  return (
    <div className="zoom-menu" ref={root}>
      {open && (
        <div
          className="zoom-menu-card"
          role="menu"
          aria-label="Zoom"
          ref={menu}
          onKeyDown={onMenuKey}
        >
          <div className="zoom-menu-steps">
            <button
              type="button"
              className="zoom-menu-step"
              aria-label="Dézoomer"
              data-zoom-focus
              onClick={() => {
                props.onStep(-1);
              }}
            >
              −
            </button>
            <input
              className="zoom-menu-field"
              aria-label="Zoom en pourcentage"
              data-zoom-focus
              value={draft ?? `${String(props.zoom)} %`}
              onFocus={(event) => {
                // Its text kept as shown ("100 %", which the parse reads) and all selected: a
                // text changed on focus would drop the selection, and what is typed would be
                // added to the old percent ("100137")
                event.currentTarget.select();
              }}
              onBlur={() => {
                setDraft(undefined);
              }}
              onChange={(event) => {
                setDraft(event.currentTarget.value);
              }}
              onKeyDown={onFieldKey}
            />
            <button
              type="button"
              className="zoom-menu-step"
              aria-label="Zoomer"
              data-zoom-focus
              onClick={() => {
                props.onStep(1);
              }}
            >
              +
            </button>
          </div>
          <div className="zoom-menu-separator" role="separator" />
          <Item
            icon={<HandIcon />}
            label="Main"
            shortcut="H"
            checked={props.hand}
            onChoose={choose(props.onHand)}
          />
          <Item
            icon={<FitIcon />}
            label="Tout voir"
            shortcut="Maj+1"
            onChoose={choose(props.onFitAll)}
          />
          <Item
            icon={<FitSelectionIcon />}
            label="Zoom sur la sélection"
            shortcut="Maj+2"
            disabled={!props.hasSelection}
            onChoose={choose(props.onFitSelection)}
          />
          <Item
            icon={<ZoomActualIcon />}
            label="Zoom à 100 %"
            shortcut="Ctrl+0"
            onChoose={choose(() => {
              props.onZoomTo(1);
            })}
          />
          <div className="zoom-menu-separator" role="separator" />
          <Item
            icon={props.uiHidden ? <ShowIcon /> : <HideIcon />}
            label={props.uiHidden ? "Afficher l'interface" : "Masquer l'interface"}
            shortcut="Ctrl+\"
            onChoose={choose(props.onToggleUi)}
          />
        </div>
      )}
      <button
        type="button"
        className="zoom-percent"
        ref={pill}
        aria-label={`Zoom ${String(props.zoom)} %, menu`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="Zoom"
        onClick={() => {
          if (open) {
            close();
          } else {
            setOpen(true);
          }
        }}
      >
        {props.zoom} %
        <ChevronIcon up={open} />
      </button>
    </div>
  );
}

/**
 * Item
 *
 * Args:
 *   - icon, label, shortcut: what the item shows
 *   - checked:  for the Hand: a menuitemcheckbox, checked while the Hand is active
 *   - disabled: inert, shown faded
 *   - onChoose: what choosing it does
 *
 * Returns: one of the menu's items
 */
function Item({
  icon,
  label,
  shortcut,
  checked,
  disabled = false,
  onChoose,
}: {
  icon: ReactNode;
  label: string;
  shortcut: string;
  checked?: boolean;
  disabled?: boolean;
  onChoose: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className="zoom-menu-item"
      role={checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      data-zoom-focus
      onClick={() => {
        if (!disabled) {
          onChoose();
        }
      }}
    >
      {icon}
      <span className="zoom-menu-label">{label}</span>
      {checked && <CheckIcon />}
      <kbd className="zoom-menu-key">{shortcut}</kbd>
    </button>
  );
}
