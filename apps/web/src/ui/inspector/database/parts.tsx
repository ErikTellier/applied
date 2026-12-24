// The controls the panels of a database page share (docs/specs/database-diagram.md, item 8): a text that
// is kept once it is written, not at each letter, so that it is one step of the history; a setting beside its
// name; the levels, the states and the rest as icons, each named by its tooltip (step DB6); a line of a list
// that opens on what more there is to say of it.
import { useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import type { Level, State } from '@applied/contracts/database';
import { ICONS, type IconName } from '../../../database/icons.js';
import { PathIcon } from '../../shell/dock-icons.js';
import { DeleteIcon } from '../../icons.js';
import { IconButton, IconChoices, Section, type IconChoice } from '../controls.js';

/** An icon of the database page, as large as the panel's. */
export const Glyph = ({ name, size = 16 }: { name: IconName; size?: number }): ReactElement => (
  <PathIcon d={ICONS[name]} size={size} width={1.7} />
);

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
 *          several of the name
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
}: {
  label: string;
  value: string;
  set: (text: string) => void;
  lines?: boolean;
  hint?: string;
  bare?: boolean;
  tall?: boolean;
  of?: string;
}): ReactElement {
  const [typed, setTyped] = useState<string | undefined>(undefined);
  // What is being left has been kept, or given up, already
  const left = useRef(false);
  const keep = (): void => {
    if (!left.current && typed !== undefined && typed.trim() !== value) {
      set(typed.trim());
    }

    left.current = false;
    setTyped(undefined);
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
        {lines ? <textarea {...props} rows={tall ? 2 : 1} /> : <input {...props} type="text" />}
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

/**
 * Item
 *
 * Args:    name: what it is, said by its buttons; icon, face: what its line shows; remove: deletes it;
 *          open: whether it is open at first; actions: more buttons, beside Delete; children: what opens
 *          under it
 * Returns: a line of a list, pressed to open and close what more it says, its buttons with it
 */
export function Item({
  name,
  icon,
  face,
  remove,
  open: first = false,
  actions,
  children,
}: {
  name: string;
  icon: ReactElement;
  face: ReactNode;
  remove: () => void;
  open?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(first);

  return (
    <div className="db-insp-item">
      <button
        type="button"
        className="db-insp-line"
        aria-label={name}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {icon}
        {face}
        <PathIcon d="M6 12h.01M12 12h.01M18 12h.01" size={15} width={2} />
      </button>
      {open && (
        <>
          {children}
          <div className="insp-row insp-arrange">
            {actions}
            <span className="insp-grow" />
            <IconButton label={`Delete ${name}`} icon={<DeleteIcon />} press={remove} danger />
          </div>
        </>
      )}
    </div>
  );
}
