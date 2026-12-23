// The zoom menu's card (docs/specs/zoom-menu.md): − the percent +, the Hand, "Zoom to fit", "Zoom to
// selection", "Zoom to 100%" and "Hide interface", each with its shortcut. Apart from its pill
// (zoom-menu.tsx), so that the first script does not carry what only a press on it shows.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
} from 'react';
import {
  CheckIcon,
  FitIcon,
  FitSelectionIcon,
  HandIcon,
  HideIcon,
  ShowIcon,
  ZoomActualIcon,
} from './icons.js';
import { parseZoomPercent } from '../board/shell-store.js';
import type { ZoomMenuProps } from './zoom-menu.js';

// The menu's elements the arrows move between, in order, those inert left out
const FOCUSABLE = '[data-zoom-focus]:not([aria-disabled="true"])';

/**
 * ZoomMenuCard
 *
 * Args:    the zoom menu's props; root: what holds it and its pill, where a press leaves it open; close:
 *          closes it, the keyboard given back to its pill when asked
 * Returns: the menu, open
 */
export function ZoomMenuCard({
  root,
  close,
  ...props
}: ZoomMenuProps & {
  root: RefObject<HTMLDivElement | null>;
  close: (toPill?: boolean) => void;
}): ReactElement {
  // The field's text while it is edited; the zoom shown otherwise
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const menu = useRef<HTMLDivElement>(null);

  // Opened, the focus on the first item; a press outside the menu and the pill closes it
  useEffect(() => {
    menu.current?.querySelector<HTMLElement>('[role^="menuitem"]')?.focus();

    const onPress = (event: PointerEvent): void => {
      if (!(event.target instanceof Node) || !root.current?.contains(event.target)) {
        close();
      }
    };

    window.addEventListener('pointerdown', onPress, true);

    return () => {
      window.removeEventListener('pointerdown', onPress, true);
    };
  }, [root, close]);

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
      close(true);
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
    <div className="zoom-menu-card" role="menu" aria-label="Zoom" ref={menu} onKeyDown={onMenuKey}>
      <div className="zoom-menu-steps">
        <button
          type="button"
          className="zoom-menu-step"
          aria-label="Zoom out"
          data-zoom-focus
          onClick={() => {
            props.onStep(-1);
          }}
        >
          −
        </button>
        <input
          className="zoom-menu-field"
          aria-label="Zoom percentage"
          data-zoom-focus
          value={draft ?? `${String(props.zoom)}%`}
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
          aria-label="Zoom in"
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
        label="Hand"
        shortcut="H"
        checked={props.hand}
        onChoose={choose(props.onHand)}
      />
      <Item
        icon={<FitIcon />}
        label="Zoom to fit"
        shortcut="Shift+1"
        onChoose={choose(props.onFitAll)}
      />
      <Item
        icon={<FitSelectionIcon />}
        label="Zoom to selection"
        shortcut="Shift+2"
        disabled={!props.hasSelection}
        onChoose={choose(props.onFitSelection)}
      />
      <Item
        icon={<ZoomActualIcon />}
        label="Zoom to 100%"
        shortcut="Ctrl+0"
        onChoose={choose(() => {
          props.onZoomTo(1);
        })}
      />
      <div className="zoom-menu-separator" role="separator" />
      <Item
        icon={props.uiHidden ? <ShowIcon /> : <HideIcon />}
        label={props.uiHidden ? 'Show interface' : 'Hide interface'}
        shortcut="Ctrl+\"
        onChoose={choose(props.onToggleUi)}
      />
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
