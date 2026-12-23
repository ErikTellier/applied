// The controls the panels of a database page share (docs/specs/database-diagram.md, item 8): a text that
// is kept once it is written, not at each letter, so that it is one step of the history; the state beside
// the real database; a line of a list that opens on what more there is to say of it.
import { useRef, useState, type KeyboardEvent, type ReactElement, type ReactNode } from 'react';
import type { State } from '@applied/contracts/database';
import { DeleteIcon } from '../../icons.js';
import { IconButton, IconChoices, Section } from '../controls.js';

/**
 * TextRow
 *
 * Args:    label: its name; value: what it says; set: called with what is written, once, when it is left
 *          by Enter, Tab or a press elsewhere and says something else; lines: whether it takes several (Shift+Enter);
 *          hint: shown while it is empty; bare: without its name before it, a reader of the page hears it
 * Returns: the field; Escape gives back what it said
 */
export function TextRow({
  label,
  value,
  set,
  lines = false,
  hint,
  bare = false,
}: {
  label: string;
  value: string;
  set: (text: string) => void;
  lines?: boolean;
  hint?: string;
  bare?: boolean;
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
    'aria-label': label,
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
        {lines ? <textarea {...props} rows={3} /> : <input {...props} type="text" />}
      </span>
    </label>
  );
}

const STATES = [
  { label: 'In place', value: 'inPlace' },
  { label: 'Planned', value: 'planned' },
  { label: 'To remove', value: 'remove' },
] as const;

/** Where it stands beside the real database: in place, to come, or to go. */
export function StateSection({
  value,
  set,
}: {
  value: State;
  set: (state: State) => void;
}): ReactElement {
  return (
    <Section title="State">
      <IconChoices<State>
        label="State"
        value={value}
        choices={STATES.map((one) => ({ ...one, icon: <span>{one.label}</span> }))}
        choose={set}
      />
    </Section>
  );
}

/** What something is for, in a section of its own. */
export function PurposeSection({
  value,
  set,
}: {
  value: string;
  set: (purpose: string) => void;
}): ReactElement {
  return (
    <Section title="What it is for">
      <TextRow label="What it is for" bare lines value={value} set={set} hint="Not said yet" />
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
 * Args:    name: what it is, said by its buttons; face: what its line shows; remove: deletes it;
 *          open: whether it is open at first; actions: more buttons, before Delete; children: what opens under it
 * Returns: a line of a list, pressed to open and close what more it says
 */
export function Item({
  name,
  face,
  remove,
  open: first = false,
  actions,
  children,
}: {
  name: string;
  face: ReactNode;
  remove: () => void;
  open?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}): ReactElement {
  const [open, setOpen] = useState(first);

  return (
    <div className="db-insp-item">
      <div className="insp-row">
        <button
          type="button"
          className="db-insp-line"
          aria-label={name}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          {face}
        </button>
        {actions}
        <IconButton label={`Delete ${name}`} icon={<DeleteIcon />} press={remove} danger />
      </div>
      {open && children}
    </div>
  );
}
