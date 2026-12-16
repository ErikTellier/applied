// The lists' menu (docs/specs/page-tree.md, Key functionality 4): opened by a right-click or a
// row's "…", at the pointer and kept inside the window. Each item has its icon and, on the right,
// its shortcut (said to screen readers by aria-keyshortcuts, so its name stays the label);
// separators part the groups; an item with a submenu opens it on hover, a click, → or Enter. The
// keyboard moves through the enabled items with ↑ ↓ (Home, End), picks with Enter or Space, and
// leaves a submenu with ← or Escape; Escape, or a press outside, closes the menu. The browser's
// own menu never shows over it.
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { ChevronIcon } from './icons.js';

/**
 * MenuEntry
 *
 * Usage:  a line of the menu: an item (its label, icon, shortcut shown and the keys it stands
 * for, whether it deletes or is disabled, what it does or the submenu it opens), a separator, or
 * anything else drawn as it is (a colour's swatches, a question before a deletion).
 */
export type MenuEntry =
  | {
      kind: 'item';
      label: string;
      icon?: ReactNode;
      shortcut?: string;
      keys?: string;
      danger?: boolean;
      disabled?: boolean;
      onPick?: () => void;
      submenu?: MenuEntry[];
    }
  | { kind: 'separator' }
  | { kind: 'element'; key: string; element: ReactElement };

// The room kept between the menu and the window's edges, in pixels
const EDGE_PX = 8;

/**
 * ListMenu
 *
 * Args:    x, y: where it opens, in the window; label: its name; entries: its lines;
 *          onClose: closed, by a pick, Escape or a press outside
 * Returns: the menu over a backdrop that closes it
 */
export function ListMenu({
  x,
  y,
  label,
  entries,
  onClose,
}: {
  x: number;
  y: number;
  label: string;
  entries: readonly MenuEntry[];
  onClose: () => void;
}): ReactElement {
  // Escape closes it wherever the keyboard is, as when a submenu left on hover took its focus
  useEffect(() => {
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <>
      <div
        className="notebook-menu-backdrop"
        onPointerDown={onClose}
        onContextMenu={(event) => {
          event.preventDefault();
          onClose();
        }}
      />
      <MenuPanel x={x} y={y} label={label} entries={entries} onClose={onClose} />
    </>
  );
}

// One panel of the menu: the top one, or a submenu beside its item (`onBack` leaves it)
function MenuPanel({
  x,
  y,
  label,
  entries,
  onClose,
  onBack,
  beside,
}: {
  x: number;
  y: number;
  label: string;
  entries: readonly MenuEntry[];
  onClose: () => void;
  onBack?: () => void;
  // A submenu's item's left edge: where it opens when there is no room on the right
  beside?: number;
}): ReactElement {
  const panel = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x, y });
  // The submenu open: its item's index, its place, and whether it takes the keyboard
  const [open, setOpen] = useState<{ index: number; x: number; y: number; left: number }>();

  // Kept inside the window once its size is known, and its first item focused
  useLayoutEffect(() => {
    const box = panel.current?.getBoundingClientRect();

    if (!box) {
      return;
    }

    const room = window.innerWidth - EDGE_PX;
    let left = x;

    if (x + box.width > room) {
      left = beside !== undefined ? beside - box.width : room - box.width;
    }

    setAt({
      x: Math.max(EDGE_PX, left),
      y: Math.max(EDGE_PX, Math.min(y, window.innerHeight - EDGE_PX - box.height)),
    });
    items(panel.current)[0]?.focus();
  }, [x, y, beside]);

  const openSubmenu = (index: number, item: HTMLElement): void => {
    const box = item.getBoundingClientRect();
    setOpen({ index, x: box.right - 2, y: box.top - 5, left: box.left + 2 });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const list = items(panel.current);
    const focused = list.indexOf(document.activeElement as HTMLElement);
    const focus = (index: number): void => {
      event.preventDefault();
      list[(index + list.length) % list.length]?.focus();
    };

    switch (event.key) {
      case 'ArrowDown':
        focus(focused + 1);
        break;
      case 'ArrowUp':
        focus(focused < 0 ? list.length - 1 : focused - 1);
        break;
      case 'Home':
        focus(0);
        break;
      case 'End':
        focus(list.length - 1);
        break;
      case 'ArrowRight': {
        const item = list[focused];

        if (item?.dataset['submenu'] !== undefined) {
          event.preventDefault();
          openSubmenu(Number(item.dataset['submenu']), item);
        }

        break;
      }
      case 'ArrowLeft':
        if (onBack) {
          event.preventDefault();
          onBack();
        }

        break;
      case 'Escape':
        event.preventDefault();
        (onBack ?? onClose)();
        break;
      default:
        return;
    }

    // Handled here: the panel holding this one does nothing more with it
    event.stopPropagation();
  };

  const submenu = open === undefined ? undefined : entries[open.index];

  return (
    <div
      ref={panel}
      className="notebook-menu list-menu"
      role="menu"
      aria-label={label}
      style={{ left: at.x, top: at.y }}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => {
        event.preventDefault();
      }}
    >
      {entries.map((entry, index) => {
        if (entry.kind === 'separator') {
          return <div key={`separator-${String(index)}`} className="list-menu-separator" />;
        }

        if (entry.kind === 'element') {
          return <div key={entry.key}>{entry.element}</div>;
        }

        const hasSubmenu = entry.submenu !== undefined;

        return (
          <button
            key={entry.label}
            type="button"
            role="menuitem"
            aria-label={entry.label}
            aria-keyshortcuts={entry.keys}
            aria-haspopup={hasSubmenu ? 'menu' : undefined}
            aria-expanded={hasSubmenu ? open?.index === index : undefined}
            data-submenu={hasSubmenu ? String(index) : undefined}
            className={
              entry.danger === true
                ? 'notebook-menu-item list-menu-item notebook-menu-danger'
                : 'notebook-menu-item list-menu-item'
            }
            disabled={entry.disabled}
            onPointerEnter={(event) => {
              if (hasSubmenu && entry.disabled !== true) {
                openSubmenu(index, event.currentTarget);
              } else {
                // The submenu left: the keyboard back on the item pointed at
                setOpen(undefined);
                event.currentTarget.focus();
              }
            }}
            onClick={(event) => {
              if (hasSubmenu) {
                openSubmenu(index, event.currentTarget);
                return;
              }

              entry.onPick?.();
            }}
          >
            <span className="list-menu-icon" aria-hidden="true">
              {entry.icon}
            </span>
            <span className="list-menu-label">{entry.label}</span>
            <span className="list-menu-shortcut" aria-hidden="true">
              {hasSubmenu ? <ChevronIcon /> : (entry.shortcut ?? '')}
            </span>
          </button>
        );
      })}
      {open && submenu?.kind === 'item' && submenu.submenu && (
        <MenuPanel
          x={open.x}
          y={open.y}
          beside={open.left}
          label={submenu.label}
          entries={submenu.submenu}
          onClose={onClose}
          onBack={() => {
            const index = open.index;
            setOpen(undefined);
            panel.current
              ?.querySelector<HTMLElement>(`:scope > [data-submenu="${String(index)}"]`)
              ?.focus();
          }}
        />
      )}
    </div>
  );
}

// The panel's own items that can be picked, in order (not its submenu's)
function items(panel: HTMLElement | null): HTMLElement[] {
  return panel
    ? Array.from(panel.querySelectorAll<HTMLElement>(':scope > [role="menuitem"]:not(:disabled)'))
    : [];
}
