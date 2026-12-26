// The controls the panels of a database page share (docs/specs/database-diagram.md, item 8): a text that
// is kept once it is written, not at each letter, so that it is one step of the history; a setting beside its
// name; the levels, the states and the rest as icons, each named by its tooltip (step DB6); a line of a list
// that opens on what more there is to say of it.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import type { Level, State } from '@applied/contracts/database';
import { ICONS, type IconName } from '../../../database/icons.js';
import { PathIcon } from '../../shell/dock-icons.js';
import { DeleteIcon } from '../../icons.js';
import { IconButton, IconChoices, Section, type IconChoice } from '../controls.js';
import { Part, useShown } from '../settings.js';

/** An icon of the database page, as large as the panel's. */
export const Glyph = ({ name, size = 16 }: { name: IconName; size?: number }): ReactElement => (
  <PathIcon d={ICONS[name]} size={size} width={1.7} />
);

// What the panels alone draw, in the same square of 24 as the page's icons (database/icons.ts)
const PATHS = {
  empty: 'M4 7h16M4 12h16M4 17h7M15 15l5 5M20 15l-5 5',
  go: 'M7 17L17 7M9 7h8v8',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
} as const;

/** An icon of the panels alone. */
export const Sign = ({
  name,
  size = 16,
}: {
  name: keyof typeof PATHS;
  size?: number;
}): ReactElement => <PathIcon d={PATHS[name]} size={size} width={1.7} />;

/** A setting: its name on the left, its control beside it. */
export const Labelled = ({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): ReactElement => (
  <div className="insp-row">
    <span className="db-insp-label" title={label}>
      {label}
    </span>
    {children}
  </div>
);

/** An empty list says so. */
export const None = (): ReactElement => <span className="insp-muted">None</span>;

/**
 * TextRow
 *
 * Args:    label: its name; value: what it says; set: called with what is written, once, when it is left
 *          by Enter, Tab or a press elsewhere and says something else; lines: whether it takes several (Shift+Enter);
 *          hint: shown while it is empty; bare: without its name before it, a reader of the page hears it;
 *          tall: whether several lines are seen while it is empty; of: what it is said of, when the panel has
 *          several of the name; done: for one that is there to be written once, it has the keyboard at once, and
 *          this is called when it is left, whether something was written or not
 * Returns: the field; Escape gives back what it said
 */
export function TextRow({
  label,
  value,
  set,
  lines = false,
  hint,
  bare = false,
  tall = true,
  of,
  done,
}: {
  label: string;
  value: string;
  set: (text: string) => void;
  lines?: boolean;
  hint?: string;
  bare?: boolean;
  tall?: boolean;
  of?: string;
  done?: () => void;
}): ReactElement {
  const field = useRef<HTMLInputElement>(null);
  const once = useRef(done !== undefined);
  const [typed, setTyped] = useState<string | undefined>(undefined);
  // What is being left has been kept, or given up, already
  const left = useRef(false);

  useEffect(() => {
    if (once.current) {
      field.current?.focus();
    }
  }, []);

  const keep = (): void => {
    if (!left.current && typed !== undefined && typed.trim() !== value) {
      set(typed.trim());
    }

    left.current = false;
    setTyped(undefined);
    done?.();
  };
  const props = {
    'aria-label': of === undefined ? label : `${label} of ${of}`,
    value: typed ?? value,
    placeholder: hint,
    autoComplete: 'off',
    spellCheck: lines,
    onChange: (event: { target: { value: string } }): void => {
      setTyped(event.target.value);
    },
    onBlur: keep,
    onKeyDown: (event: KeyboardEvent<HTMLElement>): void => {
      const enter = event.key === 'Enter' && !event.shiftKey;

      if (event.nativeEvent.isComposing || !(enter || event.key === 'Escape')) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
      left.current = event.key === 'Escape';
      event.currentTarget.blur();
    },
  };

  return (
    <label className={lines ? 'insp-row db-insp-lines' : 'insp-row'}>
      {!bare && <span className="db-insp-label">{label}</span>}
      <span className="insp-field">
        {lines ? (
          <textarea {...props} rows={tall ? 2 : 1} />
        ) : (
          <input ref={field} {...props} type="text" />
        )}
      </span>
    </label>
  );
}

const STATES: readonly IconChoice<State>[] = [
  { label: 'In place', value: 'inPlace', icon: <Glyph name="inPlace" /> },
  { label: 'Planned', value: 'planned', icon: <Glyph name="planned" /> },
  { label: 'To remove', value: 'remove', icon: <Glyph name="remove" /> },
];

/** Where it stands beside the real database: in place, to come, or to go. */
export const StateRow = ({
  value,
  set,
}: {
  value: State;
  set: (state: State) => void;
}): ReactElement => (
  <Labelled label="State">
    <IconChoices<State> label="State" value={value} choices={STATES} choose={set} />
  </Labelled>
);

/** The schema something is in, shown once it has one. */
export const SchemaRow = ({
  value,
  set,
}: {
  value: string;
  set: (schema: string) => void;
}): ReactElement => (
  <Part part="schema">
    <TextRow label="Schema" value={value} hint="None" set={set} />
  </Part>
);

/** A section whose every row may be left out, and which then is too. */
export function PartSection({
  title,
  parts,
  children,
}: {
  title: string;
  parts: readonly string[];
  children: ReactNode;
}): ReactElement | null {
  const shows = useShown();
  return parts.some(shows) ? <Section title={title}>{children}</Section> : null;
}

/** The levels of detail, `last` the name of the least: of one table, or of all of them. */
export const levels = (last: string): readonly IconChoice<Level>[] => [
  { label: 'Every column', value: 'all', icon: <Glyph name="all" /> },
  { label: 'Keys and links', value: 'keys', icon: <Glyph name="keys" /> },
  { label: last, value: 'names', icon: <Glyph name="names" /> },
];

/** What something is for, in a section of its own. */
export function DescriptionSection({
  value,
  set,
}: {
  value: string;
  set: (purpose: string) => void;
}): ReactElement {
  return (
    <Section title="Description">
      <TextRow
        label="Description"
        bare
        lines
        tall={value !== ''}
        value={value}
        set={set}
        hint="None"
      />
    </Section>
  );
}

/** Up, or down: a place among the others changed. */
export const Arrow = ({ down = false }: { down?: boolean }): ReactElement => (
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
  >
    <path d={down ? 'M8 3v10M4 9l4 4 4-4' : 'M8 13V3M4 7l4-4 4 4'} />
  </svg>
);

/** Where something stands beside the real database, as a small icon of its line; nothing for one in place. */
export const StateSign = ({ state }: { state: State }): ReactElement | null =>
  state === 'inPlace' ? null : (
    <span
      role="img"
      className="db-insp-sign"
      aria-label={state === 'planned' ? 'Planned' : 'To remove'}
      title={state === 'planned' ? 'Planned' : 'To remove'}
    >
      <Glyph name={state} size={13} />
    </span>
  );

/**
 * Item
 *
 * Args:    name: what it is, said by its buttons; icon, face: what its line shows; remove: deletes it;
 *          open: whether it is open at first; opened, toggle: whether it is, for one its list opens; tip: what its
 *          tooltip says; said: what is on the right of its line, in the place of the mark that says it opens;
 *          beside: buttons on the right of its line; actions: more buttons, beside Delete; lit: whether the board
 *          lights what it is about; children: what opens under it
 * Returns: a line of a list, pressed to open and close what more it says, its buttons with it
 */
export function Item({
  name,
  icon,
  face,
  remove,
  open: first = false,
  opened,
  toggle,
  tip,
  said,
  beside,
  actions,
  lit = false,
  children,
}: {
  name: string;
  icon: ReactElement;
  face: ReactNode;
  remove?: () => void;
  open?: boolean;
  opened?: boolean;
  toggle?: () => void;
  tip?: string | undefined;
  said?: ReactNode;
  beside?: ReactNode;
  actions?: ReactNode;
  lit?: boolean;
  children: ReactNode;
}): ReactElement {
  const [own, setOwn] = useState(first);
  const root = useRef<HTMLDivElement>(null);
  const open = opened ?? own;

  // One its list opens may be far down a long one, or open past the window's foot
  useEffect(() => {
    if (opened === true) {
      root.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [opened]);

  const line = (
    <button
      type="button"
      className={said === undefined && beside === undefined ? 'db-insp-line' : 'db-insp-line quiet'}
      aria-label={name}
      aria-expanded={open}
      title={tip}
      onClick={() => {
        setOwn(!open);
        toggle?.();
      }}
    >
      {icon}
      {face}
      {said ?? (beside === undefined && <Sign name="more" size={15} />)}
    </button>
  );

  return (
    <div ref={root} className={`db-insp-item${open ? ' open' : ''}${lit ? ' lit' : ''}`}>
      {beside === undefined ? (
        line
      ) : (
        <div className="db-insp-beside">
          {line}
          {beside}
        </div>
      )}
      {open && (
        <>
          {children}
          {(actions !== undefined || remove) && (
            <div className="insp-row insp-arrange">
              {actions}
              <span className="insp-grow" />
              {remove && (
                <IconButton label={`Delete ${name}`} icon={<DeleteIcon />} press={remove} danger />
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Chips
 *
 * Args:    label: what they are; all: those there are; chosen: those of them that are; set: called with those
 *          chosen from now on, in the order there is
 * Returns: them, pressed as they are chosen
 */
export function Chips<T extends number | string>({
  label,
  all,
  chosen,
  set,
}: {
  label: string;
  all: readonly { value: T; name: string }[];
  chosen: readonly T[];
  set: (values: T[]) => void;
}): ReactElement {
  return (
    <div role="group" aria-label={label} className="db-insp-columns">
      {all.map(({ value, name }) => (
        <button
          key={value}
          type="button"
          title={name}
          aria-pressed={chosen.includes(value)}
          onClick={() => {
            const next = chosen.includes(value)
              ? chosen.filter((one) => one !== value)
              : [...chosen, value];
            set(all.map((one) => one.value).filter((one) => next.includes(one)));
          }}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

/**
 * ChooseRow
 *
 * Args:    label: its name; icon: before what is chosen; none: what it says when nothing is; the rest as Chips'
 * Returns: a field that says what is chosen, and opens on all there are
 */
export function ChooseRow<T extends number | string>({
  label,
  icon,
  none,
  all,
  chosen,
  set,
}: {
  label: string;
  icon?: ReactElement;
  none: string;
  all: readonly { value: T; name: string }[];
  chosen: readonly T[];
  set: (values: T[]) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const names = all.filter(({ value }) => chosen.includes(value)).map(({ name }) => name);
  const words = names.length === 0 ? none : names.join(', ');

  return (
    <>
      <Labelled label={label}>
        <button
          type="button"
          className="insp-field insp-menu-field"
          aria-label={`${label}: ${words}`}
          aria-expanded={open}
          title={words}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {icon && <i className="db-insp-field-icon">{icon}</i>}
          <span>{words}</span>
          <span className="insp-grow" />
          <PathIcon d={open ? 'M8 14l4-4 4 4' : 'M8 10l4 4 4-4'} size={16} width={1.8} />
        </button>
      </Labelled>
      {open && <Chips label={label} all={all} chosen={chosen} set={set} />}
    </>
  );
}

// How many lines a list shows before it is asked for the others
const SHOWN = 10;

/**
 * Lines
 *
 * Args:    label: what they are; of: the list, in its order; isOpen: whether one is open; children: a line
 * Returns: the first of a long list, the one open wherever it is, and a line that shows the others
 * Purpose: a database has 41 functions, and what comes after them is to be reached
 */
export function Lines<T>({
  label,
  of,
  isOpen,
  children,
}: {
  label: string;
  of: readonly T[];
  isOpen: (one: T) => boolean;
  children: (one: T) => ReactNode;
}): ReactElement {
  const [whole, setWhole] = useState(false);
  // Two more take no more room than the line that says so
  const long = of.length > SHOWN + 2;
  const shown = long && !whole ? of.filter((one, at) => at < SHOWN || isOpen(one)) : of;

  return (
    <div role="group" aria-label={label} className="db-insp-items">
      {shown.map(children)}
      {long && (
        <button
          type="button"
          className="db-insp-line"
          aria-expanded={whole}
          aria-label={whole ? `Fewer ${label}` : `All ${String(of.length)} ${label}`}
          title={whole ? 'Show fewer' : 'Show them all'}
          onClick={() => {
            setWhole(!whole);
          }}
        >
          <PathIcon d={whole ? 'M8 14l4-4 4 4' : 'M8 10l4 4 4-4'} size={14} width={1.8} />
          <span className="db-insp-said">
            {whole ? 'Fewer' : `${String(of.length - shown.length)} more`}
          </span>
        </button>
      )}
    </div>
  );
}
