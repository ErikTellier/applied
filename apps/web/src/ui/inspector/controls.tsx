// The inspector's shared controls (docs/specs/inspector-figma.md, Key functionality 1), used by
// every panel so that they all read alike, as Figma's do: a Section (its title on the left, its
// actions on the right), a NumberField (an icon or a letter in front, typed, dragged on its icon,
// "Mixed" when the selection differs, its presets behind a chevron), a ColourRow (swatch, hex,
// opacity), IconChoices (a segmented row of icons, their names in tooltips), a Switch, an
// IconButton, a Popover and a Menu. Words only where an icon cannot say it: a section's title, a
// unit, a menu's entries.
import { useFieldLink } from './field-link.js';
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { hexOf } from '@applied/contracts/brick';
import { countedValue, parseCount } from '../../board/count.js';
import type { Common } from '../../board/inspector-state.js';
import { boardPaints, COLOR_ROW, FILL_ROW, TEXT_ROW } from '../../board/palette-glsl.js';
import { CustomColours, PageColours } from '../colour-picker.js';
import { isPicking } from '../pipette.js';
import { SOON } from '../shell/commands.js';
import type { TriedColour } from '../../board/colour-preview.js';
import { useTryColour } from './try-colour.js';

/** The suffix a control's name takes when the bricks selected differ. */
const MIXED = ' (mixed)';

/**
 * named
 *
 * Args:    label: a control's name; value: the selection's common value
 * Returns: the name, "(mixed)" after it when the bricks differ, so a reader of the page hears it
 */
export const named = (label: string, value: Common<unknown>): string =>
  value === 'mixed' ? `${label}${MIXED}` : label;

/**
 * keepKeyboard
 *
 * Args:    event: a press in the inspector
 * Purpose: a press keeps the keyboard where it is (an open text stays open), but a field's
 */
export const keepKeyboard = (event: MouseEvent): void => {
  if (!(
    event.target instanceof HTMLInputElement ||
    event.target instanceof HTMLTextAreaElement ||
    event.target instanceof HTMLSelectElement
  )) {
    event.preventDefault();
  }
};

/**
 * Section
 *
 * Args:
 *   - title:    its title, none for a section of one row (the head's, Align and Distribute)
 *   - actions:  what sits on the title's right (+, −, an icon)
 *   - label:    its name for a reader of the page, the title by default
 *   - children: its rows
 *
 * Returns: a section of the panel, a line under it
 */
export function Section({
  title,
  actions,
  label = title,
  children,
}: {
  title?: string | undefined;
  actions?: ReactNode;
  label?: string | undefined;
  children?: ReactNode;
}): ReactElement {
  return (
    <section aria-label={label} className="insp-section">
      {(title !== undefined || actions !== undefined) && (
        <div className="insp-section-title">
          <span aria-hidden="true">{title}</span>
          {actions !== undefined && <span className="insp-section-actions">{actions}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

/**
 * Row
 *
 * Args:    children: the controls side by side; label: a name, making it a group
 * Returns: a row of 28 px, its controls sharing its width
 */
export function Row({
  label,
  children,
}: {
  label?: string | undefined;
  children: ReactNode;
}): ReactElement {
  return (
    <div role={label === undefined ? undefined : 'group'} aria-label={label} className="insp-row">
      {children}
    </div>
  );
}

/**
 * Spacer
 *
 * Returns: an empty place as wide as an icon button, so that the fields of a section line up
 */
export const Spacer = (): ReactElement => <span className="insp-spacer" aria-hidden="true" />;

/**
 * IconButton
 *
 * Args:
 *   - label:    its name, said by its tooltip and to a reader of the page
 *   - icon:     what it draws
 *   - press:    what it does; none for a control to come, shown disabled
 *   - pressed:  for a toggle, whether it is on
 *   - disabled: why it does nothing now, for one that is not to come
 *   - danger:   whether it deletes
 *
 * Returns: a 28 px icon button
 */
export function IconButton({
  label,
  icon,
  press,
  pressed,
  disabled,
  danger = false,
  tip = label,
}: {
  label: string;
  icon: ReactElement;
  press?: (() => void) | undefined;
  pressed?: boolean | undefined;
  disabled?: string | undefined;
  danger?: boolean;
  tip?: string;
}): ReactElement {
  const off = press === undefined || disabled !== undefined;

  return (
    <button
      type="button"
      className={danger ? 'insp-icon-button insp-danger' : 'insp-icon-button'}
      aria-label={label}
      aria-pressed={pressed}
      aria-disabled={off ? true : undefined}
      title={disabled ?? (press === undefined ? SOON : tip)}
      onClick={off ? undefined : press}
    >
      {icon}
    </button>
  );
}

/**
 * Popover
 *
 * Args:
 *   - anchor:  the control it opens from
 *   - label:   its name
 *   - role:    'group' for controls, 'menu' for a list of entries
 *   - side:    the anchor's side it is level with
 *   - onClose: called on a press outside it and its anchor, or on Escape (the anchor then takes
 *              the keyboard back from it)
 *
 * Returns: a panel under its anchor (over it when the window's bottom would cut it), drawn over
 *          the board, fixed, so the panel's scrolling does not cut it
 */
export function Popover({
  anchor,
  label,
  role = 'group',
  className = 'insp-popover',
  side = 'right',
  onClose,
  children,
}: {
  anchor: HTMLElement | null;
  label: string;
  role?: 'group' | 'menu';
  className?: string;
  side?: 'left' | 'right';
  onClose: () => void;
  children: ReactNode;
}): ReactElement {
  const panel = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    const put = (): void => {
      const box = anchor?.getBoundingClientRect();
      const width = panel.current?.offsetWidth ?? 0;
      const height = panel.current?.offsetHeight ?? 0;

      if (box) {
        const below = box.bottom + 4;
        const room = below + height <= window.innerHeight - 8;
        setPlace({
          left: Math.max(
            8,
            Math.min(side === 'left' ? box.left : box.right - width, window.innerWidth - width - 8),
          ),
          top: room ? below : Math.max(8, box.top - 4 - height),
        });
      }
    };

    put();

    // Placed again when what it holds grows: a picker unfolded, an editor that has just come
    if (!panel.current || typeof ResizeObserver === 'undefined') {
      return;
    }

    const watch = new ResizeObserver(put);
    watch.observe(panel.current);

    return () => {
      watch.disconnect();
    };
  }, [anchor, side]);

  useEffect(() => {
    const onPress = (event: globalThis.PointerEvent): void => {
      const target = event.target;

      if (
        target instanceof Node &&
        !panel.current?.contains(target) &&
        !(anchor?.contains(target) ?? false)
      ) {
        onClose();
      }
    };

    // Escape closes the popover alone, wherever the keyboard is (its anchor, the board): the
    // selection stays. While its pipette is in use, Escape gives that up alone
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && !isPicking()) {
        event.preventDefault();
        event.stopPropagation();
        const inside = panel.current?.contains(document.activeElement) ?? false;
        onClose();

        // The keyboard still on the board stays there, for its own keys
        if (inside) {
          anchor?.focus();
        }
      }
    };

    document.addEventListener('pointerdown', onPress, true);
    window.addEventListener('keydown', onKey, true);

    return () => {
      document.removeEventListener('pointerdown', onPress, true);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [anchor, onClose]);

  return (
    <div
      ref={panel}
      role={role}
      aria-label={label}
      className={className}
      style={{ left: place.left, top: place.top }}
      onMouseDown={keepKeyboard}
    >
      {children}
    </div>
  );
}

/** A menu's entry: its words, what it chooses, whether it is the one the selection has. */
export interface MenuEntry {
  label: string;
  /** Its name for a reader of the page, when the words are short ("S" for "Text size S"). */
  name?: string;
  icon?: ReactElement;
  chosen?: boolean;
  /** Shown on the right, muted: a value's number, a key. */
  note?: string | undefined;
  /** How its words are written: a font's name in its own font (docs/specs/typography.md). */
  style?: CSSProperties | undefined;
  /** Whether a line parts it from the entries before. */
  apart?: boolean;
  choose: () => void;
}

/**
 * Menu
 *
 * Args:    anchor: what it opens from; label: its name; entries: its choices; onClose: called once
 *          one is chosen, or on a press outside, or Escape
 * Returns: the entries one under the other, the arrows moving among them
 */
function Menu({
  anchor,
  label,
  entries,
  onClose,
}: {
  anchor: HTMLElement | null;
  label: string;
  entries: readonly MenuEntry[];
  onClose: () => void;
}): ReactElement {
  const list = useRef<HTMLDivElement>(null);

  // Open, the keyboard goes to the entry chosen, else the first
  useEffect(() => {
    const items = list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]');
    const chosen = entries.findIndex((entry) => entry.chosen === true);
    items?.[Math.max(0, chosen)]?.focus();
    // Only when it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const items = [
      ...(list.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? []),
    ];
    const at = items.findIndex((item) => item === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

    if (step !== 0 && items.length > 0) {
      event.preventDefault();
      items[(at + step + items.length) % items.length]?.focus();
    }
  };

  return (
    <Popover anchor={anchor} label={label} role="menu" className="insp-menu" onClose={onClose}>
      <div ref={list} className="insp-menu-list" onKeyDown={onKeyDown}>
        {entries.map((entry) => (
          <button
            key={entry.label}
            type="button"
            role="menuitemradio"
            aria-checked={entry.chosen ?? false}
            aria-label={entry.name}
            className={entry.apart === true ? 'insp-menu-item insp-apart' : 'insp-menu-item'}
            onClick={() => {
              entry.choose();
              onClose();
            }}
          >
            {entry.icon}
            <span style={entry.style}>{entry.label}</span>
            {entry.note !== undefined && <span className="insp-menu-note">{entry.note}</span>}
          </button>
        ))}
      </div>
    </Popover>
  );
}

/**
 * MenuField
 *
 * Args:    label: its name ("Shape", "Text style"); face: what it shows (an icon and words);
 *          value: what it reads, for its name; entries: its menu's
 * Returns: a field as wide as its row that opens a menu, a chevron on its right
 */
export function MenuField({
  label,
  face,
  value,
  entries,
  disabled,
}: {
  label: string;
  face: ReactNode;
  value: string;
  entries: readonly MenuEntry[];
  disabled?: string | undefined;
}): ReactElement {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        ref={setButton}
        type="button"
        className="insp-field insp-menu-field"
        aria-label={`${label}: ${value}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={disabled === undefined ? undefined : true}
        title={disabled ?? label}
        onClick={() => {
          if (disabled === undefined) {
            setOpen(!open);
          }
        }}
      >
        {face}
        <span className="insp-grow" />
        <ChevronDown />
      </button>
      {open && (
        <Menu
          anchor={button}
          label={label}
          entries={entries}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/**
 * MenuButton
 *
 * Args:    label: its name; icon; entries: its menu's; disabled: why it does nothing now
 * Returns: an icon button that opens a menu: what is added is chosen among what there is
 */
export function MenuButton({
  label,
  icon,
  entries,
  disabled,
}: {
  label: string;
  icon: ReactElement;
  entries: readonly MenuEntry[];
  disabled?: string | undefined;
}): ReactElement {
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        ref={setButton}
        type="button"
        className="insp-icon-button"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-disabled={disabled === undefined ? undefined : true}
        title={disabled ?? label}
        onClick={() => {
          if (disabled === undefined) {
            setOpen(!open);
          }
        }}
      >
        {icon}
      </button>
      {open && (
        <Menu
          anchor={button}
          label={label}
          entries={entries}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </>
  );
}

/** The chevron of a field with presets, or of a menu. */
const ChevronDown = (): ReactElement => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="insp-chevron"
  >
    <path d="m5 7 3 3 3-3" />
  </svg>
);

/** A preset of a NumberField: its words in the menu, its value. */
export interface Preset {
  label: string;
  value: number;
  /** What its entry shows on the right, its number when left out. */
  note?: string | undefined;
}

// A number as the panel shows it: its thousands apart ("1 240"), at most two decimals
export const shownNumber = (value: number): string => {
  const rounded = Math.round(value * 100) / 100;
  const [whole = '', part] = String(Math.abs(rounded)).split('.');
  const spaced = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

  return `${rounded < 0 ? '−' : ''}${spaced}${part === undefined ? '' : `.${part}`}`;
};

/**
 * Each
 *
 * Usage:  what a NumberField calls when a change of its own value ("+50", "*2", "50%":
 *         docs/specs/variables-and-prefabs.md, item 8) is typed while the objects selected differ:
 *         each takes the value `of` gives from its own, held within the field's range, in one step.
 */
export type Each = (of: (own: number) => number) => void;

/**
 * NumberField
 *
 * Args:
 *   - label:    its name, said by its tooltip and to a reader of the page ("Width", "Corners")
 *   - lead:     what stands in front: a letter ("W") or an icon
 *   - value:    the selection's value, or 'mixed'
 *   - unit:     shown after the value when it helps ("%", "°")
 *   - min, max, step: its range and its step (Shift: ten steps)
 *   - presets:  the values behind its chevron, none for no chevron
 *   - set:      called with a value within its range, on Enter, on leaving the field, at the end
 *               of a drag on its lead, or with a preset
 *   - tag:      a word after the value, muted (how a side is sized: "Hug"), gone while it is typed
 *   - choices:  its chevron's menu when it is not presets: `menu` its name
 *   - shown:    what it reads in place of the number ("Auto"), the field then not typed
 *   - auto:     what the value 0 reads, out of its range ("Auto"), and the value typing, stepping or
 *               dragging starts from then
 *   - disabled: why it cannot be set
 *   - link:     the variable field it may be linked to ("width", "corners"…;
 *               docs/specs/variables-and-prefabs.md, item 11): a small icon then opens the number
 *               variables, and a linked field reads the variable's name in place of its value
 *   - each:     what sets each object from its own value, for a change of it typed while they
 *               differ; without it, the change starts from the range's least
 *
 * Returns: the field: typed (a value, an expression, or a change of what it holds: "+50", "-8",
 *          "*2", "/3", "50%", docs/specs/variables-and-prefabs.md, item 8), stepped with ↑ and ↓,
 *          dragged on its lead; Escape gives the value back
 */
export function NumberField({
  label,
  lead,
  value,
  unit,
  min,
  max,
  step = 1,
  presets,
  tag,
  choices,
  set,
  shown,
  auto,
  disabled,
  each,
  wide = false,
  link,
}: {
  label: string;
  lead: ReactNode;
  value: Common<number>;
  unit?: string | undefined;
  min: number;
  max: number;
  step?: number;
  presets?: readonly Preset[] | undefined;
  tag?: string | undefined;
  choices?: { menu: string; entries: readonly MenuEntry[] } | undefined;
  set: (value: number) => void;
  shown?: string | undefined;
  auto?: { label: string; from: number } | undefined;
  disabled?: string | undefined;
  each?: Each | undefined;
  /** Whether it takes the row's width left (a lone field) rather than a share of it. */
  wide?: boolean;
  link?: string | undefined;
}): ReactElement {
  const linking = useFieldLink(link);
  const [linkMenu, setLinkMenu] = useState(false);
  const [linkButton, setLinkButton] = useState<HTMLButtonElement | null>(null);
  const linkedName =
    linking?.linked === undefined || linking.linked === 'mixed' ? undefined : linking.linked.name;
  const isAuto = auto !== undefined && value === 0;
  const text = value === 'mixed' ? '' : isAuto ? auto.label : `${shownNumber(value)}${unit ?? ''}`;
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const [draft, setDraft] = useState<number | undefined>(undefined);
  const [menu, setMenu] = useState(false);
  const [chevron, setChevron] = useState<HTMLButtonElement | null>(null);
  const drag = useRef<{ x: number; from: number; moved: boolean } | undefined>(undefined);
  // Escape gives the value back: the blur that follows sets nothing
  const escaped = useRef(false);
  const held = (next: number): number =>
    Math.min(max, Math.max(min, Math.round(next / step) * step));
  const apply = (next: number): void => {
    setTyped(undefined);
    setDraft(undefined);

    if (Number.isFinite(next)) {
      const kept = held(next);

      if (kept !== value) {
        set(kept);
      }
    }
  };
  const off = disabled !== undefined || shown !== undefined;
  const base = value === 'mixed' ? min : isAuto ? auto.from : value;
  // What was typed counted: a change of the value held starts from each object's own when they
  // differ, from the value shown otherwise
  // A text typed is counted once: Enter applies it, and the blur that follows (the keyboard given
  // back to the board) must not apply "+50" a second time
  const spent = useRef(false);
  const counted = (raw: string): void => {
    if (spent.current) {
      return;
    }

    spent.current = true;
    const count = parseCount(raw, unit);

    if (count?.relative && value === 'mixed' && each) {
      setTyped(undefined);
      each((own) => held(count.of(own)));
      return;
    }

    apply(count ? count.of(base) : Number.NaN);
  };

  // A drag on the lead: a step a pixel (Shift: ten), the value applied once let go, one step of
  // the history
  const onLeadDown = (event: PointerEvent<HTMLSpanElement>): void => {
    if (off || event.button !== 0) {
      return;
    }

    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, from: base, moved: false };
  };
  const onLeadMove = (event: PointerEvent<HTMLSpanElement>): void => {
    const now = drag.current;

    if (!now) {
      return;
    }

    const dx = event.clientX - now.x;
    now.moved ||= dx !== 0;
    setDraft(held(now.from + dx * step * (event.shiftKey ? 10 : 1)));
  };
  const onLeadUp = (): void => {
    const now = drag.current;
    drag.current = undefined;

    if (now?.moved && draft !== undefined) {
      apply(draft);
    } else {
      setDraft(undefined);
    }
  };

  return (
    <div
      className={`insp-field insp-number${wide ? ' insp-wide' : ''}${off ? ' insp-off' : ''}`}
      title={disabled ?? label}
    >
      <span
        className="insp-lead"
        aria-hidden="true"
        onPointerDown={onLeadDown}
        onPointerMove={onLeadMove}
        onPointerUp={onLeadUp}
        onPointerCancel={onLeadUp}
      >
        {lead}
      </span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={named(label, value)}
        aria-disabled={off ? true : undefined}
        readOnly={off}
        value={
          shown ??
          typed ??
          (draft === undefined ? (linkedName ?? text) : `${shownNumber(draft)}${unit ?? ''}`)
        }
        data-linked={linkedName === undefined ? undefined : ''}
        placeholder={value === 'mixed' ? 'Mixed' : undefined}
        onFocus={(event) => {
          if (!off) {
            event.currentTarget.select();
          }
        }}
        onChange={(event) => {
          spent.current = false;
          setTyped(event.target.value);
        }}
        onKeyDown={(event) => {
          // The board's keys stay off a field being typed in
          event.stopPropagation();

          if (event.key === 'Enter') {
            if (typed !== undefined) {
              counted(typed);
            }
          } else if (event.key === 'Escape') {
            escaped.current = true;
            setTyped(undefined);
            event.currentTarget.blur();
          } else if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !off) {
            event.preventDefault();
            const from = typed === undefined ? base : countedValue(typed, base, unit);
            const by = step * (event.shiftKey ? 10 : 1) * (event.key === 'ArrowUp' ? 1 : -1);
            apply(from + by);
          }
        }}
        onBlur={() => {
          if (escaped.current) {
            escaped.current = false;
          } else if (typed !== undefined) {
            counted(typed);
          }
        }}
      />
      {tag !== undefined && typed === undefined && (
        <span className="insp-field-tag" aria-hidden="true">
          {tag}
        </span>
      )}
      {linking && !off && (linking.choices.length > 0 || linking.linked !== undefined) && (
        <button
          ref={setLinkButton}
          type="button"
          className="insp-link-button"
          aria-label={`${label} variable`}
          aria-haspopup="menu"
          aria-expanded={linkMenu}
          aria-pressed={linkedName !== undefined}
          title={linkedName ?? `Link ${label.toLowerCase()} to a variable`}
          onClick={() => {
            setLinkMenu(!linkMenu);
          }}
        >
          <LinkIcon />
        </button>
      )}
      {linkMenu && linking && (
        <Menu
          anchor={linkButton}
          label={`${label} variables`}
          entries={[
            ...linking.choices.map((variable) => ({
              label: variable.name,
              chosen: linking.linked !== 'mixed' && linking.linked?.id === variable.id,
              note: shownNumber(variable.number ?? variable.style?.size ?? 0),
              choose: () => {
                linking.link(variable.id);
              },
            })),
            ...(linking.linked === undefined
              ? []
              : [
                  {
                    label: 'Unlink',
                    choose: () => {
                      linking.link(null);
                    },
                  },
                ]),
          ]}
          onClose={() => {
            setLinkMenu(false);
          }}
        />
      )}
      {(choices !== undefined || (presets !== undefined && presets.length > 0)) && (
        <button
          ref={setChevron}
          type="button"
          className="insp-chevron-button"
          aria-label={choices?.menu ?? `${label} presets`}
          aria-haspopup="menu"
          aria-expanded={menu}
          aria-disabled={disabled === undefined ? undefined : true}
          title={choices?.menu ?? `${label} presets`}
          onClick={() => {
            if (disabled === undefined) {
              setMenu(!menu);
            }
          }}
        >
          <ChevronDown />
        </button>
      )}
      {menu && choices && (
        <Menu
          anchor={chevron}
          label={choices.menu}
          entries={choices.entries}
          onClose={() => {
            setMenu(false);
          }}
        />
      )}
      {menu && !choices && presets && (
        <Menu
          anchor={chevron}
          label={`${label} presets`}
          entries={presets.map((preset) => ({
            label: preset.label,
            name: `${label} ${preset.label}`,
            chosen: value === preset.value,
            note:
              preset.note ??
              (preset.label === shownNumber(preset.value) ? undefined : shownNumber(preset.value)),
            // A preset is set as it is, even one out of the typed range (a free text's Auto)
            choose: () => {
              setTyped(undefined);
              setDraft(undefined);

              if (preset.value !== value) {
                set(preset.value);
              }
            },
          }))}
          onClose={() => {
            setMenu(false);
          }}
        />
      )}
    </div>
  );
}

/** A choice of IconChoices: its name, its icon, its value; no value for one to come. */
export interface IconChoice<T> {
  label: string;
  icon: ReactElement;
  value: T | undefined;
  /** Its key, said in its tooltip after its name. */
  keys?: string;
}

/**
 * IconChoices
 *
 * Args:
 *   - label:    the group's name ("Route", "Corners")
 *   - value:    the selection's, or 'mixed' (none pressed, the group's name saying so)
 *   - choices:  the icons, in order
 *   - choose:   called with the value pressed
 *   - keepFocus: a press leaves the keyboard where it is (a text being written stays open)
 *
 * Returns: a segmented row of icons, one Tab stop: the arrows, Home and End move among them; a
 *          choice's name and key in its tooltip and its `aria-label`
 */
export function IconChoices<T>({
  label,
  value,
  choices,
  choose,
  pressed,
  keepFocus = false,
  narrow = false,
}: {
  label: string;
  value: Common<T> | undefined;
  choices: readonly IconChoice<T>[];
  choose: (value: T) => void;
  /** Whether a choice is pressed, for toggles each of their own (the lines' styles). */
  pressed?: (choice: IconChoice<T>) => boolean;
  keepFocus?: boolean;
  /** Whether it takes its content's width rather than the row's. */
  narrow?: boolean;
}): ReactElement {
  const isOn = (choice: IconChoice<T>): boolean =>
    pressed ? pressed(choice) : choice.value !== undefined && value === choice.value;
  const [focused, setFocused] = useState<number | undefined>(undefined);
  const stop = focused ?? Math.max(0, choices.findIndex(isOn));
  const count = choices.length;

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const by =
      event.key === 'ArrowRight' || event.key === 'ArrowDown'
        ? 1
        : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
          ? -1
          : 0;
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? count - 1
          : by === 0
            ? undefined
            : (stop + by + count) % count;

    if (next === undefined) {
      return;
    }

    event.preventDefault();
    setFocused(next);
    event.currentTarget.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div
      role="group"
      aria-label={value === undefined ? label : named(label, value)}
      className={narrow ? 'insp-seg insp-narrow' : 'insp-seg'}
      onKeyDown={onKeyDown}
    >
      {choices.map((choice, i) => {
        const chosen = choice.value;

        return (
          <button
            key={choice.label}
            type="button"
            aria-label={choice.label}
            aria-pressed={chosen === undefined ? undefined : isOn(choice)}
            aria-disabled={chosen === undefined ? true : undefined}
            title={
              chosen === undefined
                ? SOON
                : choice.keys === undefined
                  ? choice.label
                  : `${choice.label} (${choice.keys})`
            }
            tabIndex={i === stop ? 0 : -1}
            onFocus={() => {
              setFocused(i);
            }}
            onMouseDown={
              keepFocus
                ? (event) => {
                    event.preventDefault();
                  }
                : undefined
            }
            onClick={
              chosen === undefined
                ? undefined
                : () => {
                    choose(chosen);
                  }
            }
          >
            {choice.icon}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Switch
 *
 * Args:    label: what it turns on, on its left; value: on, off or 'mixed'; set: called with the
 *          new value; tip: what it does
 * Returns: an on/off with its label on the left
 */
export function Switch({
  label,
  value,
  set,
  tip = label,
}: {
  label: string;
  value: Common<boolean>;
  set: (on: boolean) => void;
  tip?: string;
}): ReactElement {
  return (
    <div className="insp-row insp-switch-row">
      <span aria-hidden="true">{label}</span>
      <span className="insp-grow" />
      <button
        type="button"
        role="switch"
        className="insp-switch"
        aria-label={named(label, value)}
        aria-checked={value === 'mixed' ? 'mixed' : value}
        title={tip}
        onClick={() => {
          set(value !== true);
        }}
      >
        <span />
      </button>
    </div>
  );
}

/** A palette's colour: its name, its CSS colour and border (a fill's). */
export interface PaletteEntry {
  name: string;
  color: string;
  border?: string | undefined;
}

/**
 * Palette
 *
 * Args:
 *   - label:   the group's name ("Fill colors", "Colours"), each colour named after `prefix`
 *   - prefix:  the colours' names' first word ("Fill", "Colour")
 *   - entries: the theme's colours, by index
 *   - value:   the selection's paint, or 'mixed'
 *   - choose:  called with a colour's index
 *   - round:   circles (a note's colours) rather than squares
 *
 * Returns: the theme's colours in a row, the one the selection has pressed
 */
function Palette({
  label,
  prefix,
  entries,
  value,
  choose,
  round = false,
  tries,
}: {
  label: string;
  prefix: string;
  entries: readonly PaletteEntry[];
  value: Common<number>;
  choose: (index: number) => void;
  round?: boolean;
  tries?: TriedColour | undefined;
}): ReactElement {
  const over = useTryColour(tries);

  return (
    <div role="group" aria-label={label} className={round ? 'insp-dots' : 'insp-swatches'}>
      {entries.map((entry, index) => (
        <button
          key={entry.name}
          type="button"
          aria-label={`${prefix} ${entry.name}`}
          aria-pressed={value === index}
          title={`${entry.name[0]?.toUpperCase() ?? ''}${entry.name.slice(1)} · ${entry.color.slice(1)}`}
          style={{ background: entry.color, borderColor: entry.border }}
          {...over(index)}
          onClick={() => {
            choose(index);
          }}
        />
      ))}
    </div>
  );
}

/** Which of the palette's rows a colour is drawn from: a fill's, a line's, a text's. */
export type PaintKind = 'fill' | 'color' | 'text';

/** The palette's row of each. */
export const PAINT_ROWS: Record<PaintKind, number> = {
  fill: FILL_ROW,
  color: COLOR_ROW,
  text: TEXT_ROW,
};

/**
 * paintCss, paintHex
 *
 * Args:    kind: the palette's row; value: a paint (a theme's index or the board's own id)
 * Returns: its CSS colour, and its hex as the row reads it ("FFFFFF")
 */
export const paintCss = (kind: PaintKind, value: number): string =>
  boardPaints.css(PAINT_ROWS[kind], value);

export const paintHex = (kind: PaintKind, value: number): string =>
  hexOf(boardPaints.rgba(PAINT_ROWS[kind], value)).slice(1);

/**
 * ColourProps
 *
 * Usage:  a colour to choose, the same in a row with its code and in swatches:
 *   - label:   the colour's name ("Fill", "Colour", "Text colour")
 *   - field:   'fill' or 'color': which paints it takes
 *   - kind:    the palette's row it is drawn from, the field's by default ('text' for a text's)
 *   - value:   the selection's paint, or 'mixed'
 *   - entries: the theme's colours, shown first in its picker
 *   - palette: the picker's group's name ("Fill colors", "Colours"), its colours named after
 *              `prefix` ("Fill purple", "Colour Red")
 *   - set:     called with a paint
 *   - tries:   the property its colours are tried on as the pointer goes over them, none for a colour
 *              that is not of the objects selected
 */
export interface ColourProps {
  label: string;
  field: 'fill' | 'color';
  kind?: PaintKind | undefined;
  value: Common<number>;
  entries: readonly PaletteEntry[];
  palette: string;
  prefix: string;
  set: (paint: number) => void;
  tries?: TriedColour | undefined;
}

/**
 * ColourChoices
 *
 * Args:    see ColourProps
 * Returns: the colours to choose from: the page's, the theme's, the board's own and +
 */
export function ColourChoices({
  field,
  kind = field,
  value,
  entries,
  palette,
  prefix,
  set,
  tries,
}: ColourProps): ReactElement {
  return (
    <>
      <PageColours row={PAINT_ROWS[kind]} field={field} value={value} onPick={set} />
      <Palette
        label={palette}
        prefix={prefix}
        entries={entries}
        value={value}
        choose={set}
        tries={tries}
      />
      <CustomColours field={field} value={value} onPick={set} />
    </>
  );
}

/**
 * ColourPopover
 *
 * Args:    see ColourProps; anchor: the button it opens from; more: an entry under the colours, for
 *          a fill that is not one ("Picture…"); onClose: closes it
 * Returns: the colour's picker: the page's colours, the theme's, the board's own and +
 */
export function ColourPopover({
  anchor,
  more,
  onClose,
  ...colour
}: ColourProps & {
  anchor: HTMLElement | null;
  more?: { label: string; press: () => void } | undefined;
  onClose: () => void;
}): ReactElement {
  return (
    <Popover anchor={anchor} label={`${colour.label} colours`} onClose={onClose}>
      <ColourChoices {...colour} />
      {more && (
        <button
          type="button"
          className="insp-text-button"
          onClick={() => {
            onClose();
            more.press();
          }}
        >
          {more.label}
        </button>
      )}
    </Popover>
  );
}

/**
 * ColourRow
 *
 * Args:    see ColourProps, and
 *   - opacity: the opacity's value and setter, where the selection has one
 *   - remove:  what − does, where taking the colour away has a meaning
 *   - hex:     what the row reads, when it is not the paint's whole hex (a shadow's colour, whose
 *              opacity stands beside it)
 *   - more:    an entry under the colours, for a fill that is not one ("Picture…")
 *
 * Returns: the row: a swatch opening the picker (the theme's colours, the board's own and +), the
 *          hex, the opacity; then − where it applies
 */
export function ColourRow({
  opacity,
  remove,
  hex,
  more,
  ...colour
}: ColourProps & {
  opacity?: { value: Common<number>; set: (percent: number) => void } | undefined;
  remove?: { label: string; press: () => void } | undefined;
  hex?: string | undefined;
  more?: { label: string; press: () => void } | undefined;
}): ReactElement {
  const { label, field, kind = field, value } = colour;
  const [button, setButton] = useState<HTMLButtonElement | null>(null);
  const [open, setOpen] = useState(false);
  const mixed = value === 'mixed';

  return (
    <div className="insp-row">
      <div className="insp-field insp-colour">
        <button
          ref={setButton}
          type="button"
          className={mixed ? 'insp-swatch insp-swatch-mixed' : 'insp-swatch'}
          aria-label={
            mixed ? `${label}${MIXED}` : `${label}: ${paintHex(kind, value)}, choose a colour`
          }
          aria-haspopup="true"
          aria-expanded={open}
          title={`${label}: choose a colour`}
          style={mixed ? undefined : { background: paintCss(kind, value) }}
          onClick={() => {
            setOpen(!open);
          }}
        />
        <span className={mixed ? 'insp-hex insp-muted' : 'insp-hex'} aria-hidden="true">
          {mixed ? 'Mixed' : (hex ?? paintHex(kind, value))}
        </span>
        <span className="insp-grow" />
        {opacity && <OpacityField label={`${label} opacity`} {...opacity} />}
      </div>
      {remove ? (
        <IconButton label={remove.label} icon={<MinusIcon />} press={remove.press} />
      ) : (
        <Spacer />
      )}
      {open && (
        <ColourPopover
          anchor={button}
          {...colour}
          more={more}
          onClose={() => {
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}

/**
 * OpacityField
 *
 * Args:    label: its name; value: the opacity in percent, or 'mixed'; set: called with it typed
 * Returns: the opacity in a colour's row: a short number in %, typed
 */
export function OpacityField({
  label,
  value,
  set,
}: {
  label: string;
  value: Common<number>;
  set: (percent: number) => void;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  const escaped = useRef(false);
  const text = value === 'mixed' ? '' : `${String(value)} %`;
  const apply = (raw: string): void => {
    setTyped(undefined);
    // It counts as the number fields do (docs/specs/variables-and-prefabs.md, item 8)
    const percent = Math.round(countedValue(raw, value === 'mixed' ? 100 : value, '%'));

    if (Number.isFinite(percent)) {
      const held = Math.min(100, Math.max(0, percent));

      if (held !== value) {
        set(held);
      }
    }
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      className="insp-opacity"
      aria-label={named(label, value)}
      title={label}
      value={typed ?? text}
      placeholder={value === 'mixed' ? 'Mixed' : undefined}
      onFocus={(event) => {
        event.currentTarget.select();
      }}
      onChange={(event) => {
        setTyped(event.target.value);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();

        if (event.key === 'Enter' && typed !== undefined) {
          apply(typed);
        } else if (event.key === 'Escape') {
          escaped.current = true;
          setTyped(undefined);
          event.currentTarget.blur();
        }
      }}
      onBlur={() => {
        if (escaped.current) {
          escaped.current = false;
        } else if (typed !== undefined) {
          apply(typed);
        }
      }}
    />
  );
}

// The panel's small icons, 16 px, the canvas's strokes
function Glyph({ children, width = 1.4 }: { children: ReactNode; width?: number }): ReactElement {
  return (
    <svg
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {children}
    </svg>
  );
}

/**
 * LineWeight
 *
 * Args:    width: the line's, in the icon's pixels
 * Returns: a line of that width: a stroke's width chosen by eye
 */
export const LineWeight = ({ width }: { width: number }): ReactElement => (
  <Glyph width={width}>
    <path d="M3 8h10" />
  </Glyph>
);

/** + and −, a section's actions. */
export const PlusIcon = (): ReactElement => (
  <Glyph>
    <path d="M8 4v8M4 8h8" />
  </Glyph>
);
export const MinusIcon = (): ReactElement => (
  <Glyph>
    <path d="M4 8h8" />
  </Glyph>
);

/** The fields' and choices' icons, drawn as the canvas draws them (16 px). */
export const ICONS = {
  angle: (): ReactElement => (
    <Glyph>
      <path d="M3 13h10M3 13 11 5M7 13a4 4 0 0 0-1.2-2.8" />
    </Glyph>
  ),
  turn: (): ReactElement => (
    <Glyph>
      <path d="M12.5 7.5a4.5 4.5 0 1 1-1.3-3.2M12.5 2.5v3h-3" />
    </Glyph>
  ),
  // A block free of its frame, at whose corners alone the frame shows, as Figma's
  absolute: (): ReactElement => (
    <Glyph>
      <path d="M2.5 5V2.5H5M11 2.5h2.5V5M13.5 11v2.5H11M5 13.5H2.5V11" />
      <rect x="5.5" y="5.5" width="5" height="5" rx="1" />
    </Glyph>
  ),
  // The crop marks of a frame that cuts what it holds
  clip: (): ReactElement => (
    <Glyph>
      <path d="M4.5 1.5v10h10M1.5 4.5h10v10" />
    </Glyph>
  ),
  ratio: (): ReactElement => (
    <Glyph>
      <path d="M6.5 9.5 9.5 6.5M5 7.5l-1.5 1.5a2 2 0 0 0 3 3L8 10.5M11 8.5l1.5-1.5a2 2 0 0 0-3-3L8 5.5" />
    </Glyph>
  ),
  // How far a shadow's edge is moved out: a box, its sides pushed
  spread: (): ReactElement => (
    <Glyph>
      <path d="M5.5 5.5h5v5h-5zM8 3V1.5M8 14.5V13M3 8H1.5M14.5 8H13" />
    </Glyph>
  ),
  eye: (): ReactElement => (
    <Glyph>
      <path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8Z" />
      <circle cx="8" cy="8" r="1.8" />
    </Glyph>
  ),
  eyeOff: (): ReactElement => (
    <Glyph>
      <path d="M1.8 7.2C3 9.2 5.2 10.6 8 10.6s5-1.4 6.2-3.4M4.2 9.6 3.2 11.2M8 10.6v2M11.8 9.6l1 1.6" />
    </Glyph>
  ),
  // What a row of a list is dragged by
  grip: (): ReactElement => (
    <Glyph>
      <path d="M6 4.5v.01M10 4.5v.01M6 8v.01M10 8v.01M6 11.5v.01M10 11.5v.01" />
    </Glyph>
  ),
  blur: (): ReactElement => (
    <Glyph>
      <circle cx="8" cy="8" r="2" />
      <path d="M8 2.5v.01M8 13.5v.01M2.5 8h.01M13.5 8h.01M4.1 4.1h.01M11.9 4.1h.01M4.1 11.9h.01M11.9 11.9h.01" />
    </Glyph>
  ),
  corners: (): ReactElement => (
    <Glyph>
      <path d="M3 13V8a5 5 0 0 1 5-5h5" />
    </Glyph>
  ),
  cornerSquare: (): ReactElement => (
    <Glyph>
      <path d="M3 13V3h10" />
    </Glyph>
  ),
  cornerDefault: (): ReactElement => (
    <Glyph>
      <path d="M3 13V7a4 4 0 0 1 4-4h6" />
    </Glyph>
  ),
  cornerLarge: (): ReactElement => (
    <Glyph>
      <path d="M3 13v-1a9 9 0 0 1 9-9h1" />
    </Glyph>
  ),
  cornerPill: (): ReactElement => (
    <Glyph>
      <rect x="1.5" y="5" width="13" height="6" rx="3" />
    </Glyph>
  ),
  slant: (): ReactElement => (
    <Glyph>
      <path d="M4.5 12.5 6.5 3.5h6l-2 9z" />
    </Glyph>
  ),
  points: (): ReactElement => (
    <Glyph>
      <path d="M2.5 8 5 4h6l2.5 4L11 12H5z" />
    </Glyph>
  ),
  strokeWidth: (): ReactElement => (
    <Glyph>
      <path d="M3 4h10M3 8h10" />
      <path d="M3 12.5h10" strokeWidth="2.4" />
    </Glyph>
  ),
  solid: (): ReactElement => (
    <Glyph>
      <path d="M2 8h12" />
    </Glyph>
  ),
  dashed: (): ReactElement => (
    <Glyph>
      <path d="M2 8h12" strokeDasharray="3 2.5" />
    </Glyph>
  ),
  dotted: (): ReactElement => (
    <Glyph width={2}>
      <path d="M2 8h12" strokeDasharray="0.1 3" />
    </Glyph>
  ),
  textSize: (): ReactElement => (
    <Glyph>
      <path d="M4 4h8M8 4v9" />
    </Glyph>
  ),
  lineHeight: (): ReactElement => (
    <Glyph>
      <path d="M3 3h10M3 13h10M8 5.5v5M6.5 7 8 5.5 9.5 7M6.5 9 8 10.5 9.5 9" />
    </Glyph>
  ),
  opacity: (): ReactElement => (
    <Glyph>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5v11a5.5 5.5 0 0 0 0-11z" fill="currentColor" />
    </Glyph>
  ),
  alignLeft: (): ReactElement => (
    <Glyph>
      <path d="M3 4h10M3 8h6M3 12h8" />
    </Glyph>
  ),
  alignCentre: (): ReactElement => (
    <Glyph>
      <path d="M3 4h10M5 8h6M4 12h8" />
    </Glyph>
  ),
  alignRight: (): ReactElement => (
    <Glyph>
      <path d="M3 4h10M7 8h6M5 12h8" />
    </Glyph>
  ),
  mono: (): ReactElement => (
    <Glyph>
      <path d="m6 5-3 3 3 3M10 5l3 3-3 3" />
    </Glyph>
  ),
  bullets: (): ReactElement => (
    <Glyph>
      <path d="M7 5h6M7 11h6" />
      <circle cx="4" cy="5" r=".8" />
      <circle cx="4" cy="11" r=".8" />
    </Glyph>
  ),
  checks: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="4.5" width="6" height="6" rx="1.2" />
      <path d="m4 7.4 1.2 1.2L7.2 6M11 7.5h3" />
    </Glyph>
  ),
  numbers: (): ReactElement => (
    <Glyph>
      <path d="M7.5 5h6M7.5 11h6M3 3.8l1-.8v3.6M2.8 9.8c.2-1 2-.9 1.9.1 0 .7-1 1.2-1.9 2.2h2" />
    </Glyph>
  ),
  gap: (): ReactElement => (
    <Glyph>
      <path d="M3 3h10M3 13h10M8 6v4" />
    </Glyph>
  ),
  padding: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      <rect x="5.5" y="5.5" width="5" height="5" rx=".5" strokeDasharray="1.5 1.5" />
    </Glyph>
  ),
  columns: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="3" width="11" height="10" rx="1" />
      <path d="M6.2 3v10M9.8 3v10" />
    </Glyph>
  ),
  // What a layout may say (docs/specs/layouts-without-limits.md, step 4)
  lineGap: (): ReactElement => (
    <Glyph>
      <path d="M3 2.5h3M10 2.5h3M3 13.5h3M10 13.5h3M3 6h10M3 10h10" />
    </Glyph>
  ),
  padSides: (): ReactElement => (
    <Glyph>
      <path d="M5 2.5h6M5 13.5h6M2.5 5v6M13.5 5v6" />
    </Glyph>
  ),
  padLeft: (): ReactElement => (
    <Glyph>
      <rect x="3" y="3" width="10" height="10" rx="1" opacity=".45" />
      <path d="M3 4v8" strokeWidth="2.2" />
    </Glyph>
  ),
  padRight: (): ReactElement => (
    <Glyph>
      <rect x="3" y="3" width="10" height="10" rx="1" opacity=".45" />
      <path d="M13 4v8" strokeWidth="2.2" />
    </Glyph>
  ),
  padTop: (): ReactElement => (
    <Glyph>
      <rect x="3" y="3" width="10" height="10" rx="1" opacity=".45" />
      <path d="M4 3h8" strokeWidth="2.2" />
    </Glyph>
  ),
  padBottom: (): ReactElement => (
    <Glyph>
      <rect x="3" y="3" width="10" height="10" rx="1" opacity=".45" />
      <path d="M4 13h8" strokeWidth="2.2" />
    </Glyph>
  ),
  wrap: (): ReactElement => (
    <Glyph>
      <path d="M2.5 4.5H11a2.75 2.75 0 0 1 0 5.5H6M8 7.8 5.8 10 8 12.2" />
    </Glyph>
  ),
  columnList: (): ReactElement => (
    <Glyph>
      <path d="M6 4h7.5M6 8h7.5M6 12h7.5M2.8 4h.01M2.8 8h.01M2.8 12h.01" />
    </Glyph>
  ),
  packStart: (): ReactElement => (
    <Glyph>
      <path d="M2.5 2.5v11" />
      <rect x="4.5" y="5" width="2.6" height="6" rx=".8" />
      <rect x="8.6" y="5" width="2.6" height="6" rx=".8" />
    </Glyph>
  ),
  packMiddle: (): ReactElement => (
    <Glyph>
      <path d="M8 2.5v11" />
      <rect x="3.6" y="5" width="2.6" height="6" rx=".8" />
      <rect x="9.8" y="5" width="2.6" height="6" rx=".8" />
    </Glyph>
  ),
  packEnd: (): ReactElement => (
    <Glyph>
      <path d="M13.5 2.5v11" />
      <rect x="4.8" y="5" width="2.6" height="6" rx=".8" />
      <rect x="8.9" y="5" width="2.6" height="6" rx=".8" />
    </Glyph>
  ),
  spaceBetween: (): ReactElement => (
    <Glyph>
      <path d="M2.2 2.5v11M13.8 2.5v11" />
      <rect x="4" y="5" width="2.4" height="6" rx=".8" />
      <rect x="9.6" y="5" width="2.4" height="6" rx=".8" />
    </Glyph>
  ),
  asFrame: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2 1.8" />
      <path d="M6 10.5 8 5.5l2 5M6.7 9h2.6" />
    </Glyph>
  ),
  spanColumns: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="3.5" width="11" height="4" rx="1" fill="currentColor" fillOpacity=".25" />
      <path d="M2.5 10.5H7V13H2.5zM9 10.5h4.5V13H9z" />
    </Glyph>
  ),
  spanRows: (): ReactElement => (
    <Glyph>
      <rect x="3.5" y="2.5" width="4" height="11" rx="1" fill="currentColor" fillOpacity=".25" />
      <path d="M10.5 2.5H13V7h-2.5zM10.5 9H13v4.5h-2.5z" />
    </Glyph>
  ),
  leastWidth: (): ReactElement => (
    <Glyph>
      <path d="M8 3v10M1.5 8h4M14.5 8h-4M4 6.2 5.8 8 4 9.8M12 6.2 10.2 8 12 9.8" />
    </Glyph>
  ),
  largestWidth: (): ReactElement => (
    <Glyph>
      <path d="M2.5 3v10M13.5 3v10M5 8h6M6.5 6.5 5 8l1.5 1.5M9.5 6.5 11 8 9.5 9.5" />
    </Glyph>
  ),
  leastHeight: (): ReactElement => (
    <Glyph>
      <path d="M3 8h10M8 1.5v4M8 14.5v-4M6.2 4 8 5.8 9.8 4M6.2 12 8 10.2 9.8 12" />
    </Glyph>
  ),
  largestHeight: (): ReactElement => (
    <Glyph>
      <path d="M3 2.5h10M3 13.5h10M8 5v6M6.5 6.5 8 5l1.5 1.5M6.5 9.5 8 11l1.5-1.5" />
    </Glyph>
  ),
  down: (): ReactElement => (
    <Glyph>
      <path d="M8 3v10M4.5 9.5 8 13l3.5-3.5" />
    </Glyph>
  ),
  right: (): ReactElement => (
    <Glyph>
      <path d="M3 8h10M9.5 4.5 13 8l-3.5 3.5" />
    </Glyph>
  ),
  swap: (): ReactElement => (
    <Glyph>
      <path d="M3 5.5h10l-2-2M13 10.5H3l2 2" />
    </Glyph>
  ),
  autoRoute: (): ReactElement => (
    <Glyph>
      <path d="M3.5 8a4.5 4.5 0 1 0 1.3-3.2M3.5 2.5v3h3" />
    </Glyph>
  ),
  pen: (): ReactElement => (
    <Glyph>
      <path d="m3 13 1-3.5 6.5-6.5 2.5 2.5L6.5 12z" />
    </Glyph>
  ),
  highlighter: (): ReactElement => (
    <Glyph>
      <path d="m4 10 6-6 2.5 2.5-6 6zM4 10l-1.5 3.5H6" />
    </Glyph>
  ),
  original: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="4" width="11" height="8" rx="1" />
      <path d="M5 6.5h2.5M5 6.5V9M11 9.5H8.5M11 9.5V7" />
    </Glyph>
  ),
  group: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1.5" strokeDasharray="2 2" />
      <rect x="5" y="5" width="6" height="6" rx="1" />
    </Glyph>
  ),
  ungroup: (): ReactElement => (
    <Glyph>
      <rect x="2.5" y="2.5" width="6" height="6" rx="1" />
      <rect x="7.5" y="7.5" width="6" height="6" rx="1" />
    </Glyph>
  ),
  replace: (): ReactElement => (
    <Glyph>
      <path d="M3 5.5h10l-2-2M13 10.5H3l2 2" />
    </Glyph>
  ),
  openPage: (): ReactElement => (
    <Glyph>
      <path d="M9 3h4v4M13 3 7.5 8.5M11 9.5V13H3V5h3.5" />
    </Glyph>
  ),
} as const;

// A link's icon, 12 px: two rings
const LinkIcon = (): ReactElement => (
  <svg
    aria-hidden="true"
    width="12"
    height="12"
    viewBox="0 0 12 12"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.3"
    strokeLinecap="round"
  >
    <path d="M5 7 7 5M4.2 5.6 3 6.8a1.7 1.7 0 0 0 2.4 2.4l1.2-1.2M7.8 6.4 9 5.2A1.7 1.7 0 0 0 6.6 2.8L5.4 4" />
  </svg>
);
