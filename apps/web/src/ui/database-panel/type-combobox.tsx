// The column's Type field (docs/specs/database-editor.md, item 12): a combobox of the dialect's
// types and the page's enums, filtered as it is typed; ↑ and ↓ move in the list, Enter or a click
// picks, Escape closes the list (then puts the saved type back). Any text is accepted: a type
// outside the dialect is a problem, never refused. The type is saved once, when picked or when the
// field is left, as one undo step; its parameters stay while its name does, its array always.
import { useEffect, useId, useRef, useState, type ReactElement } from 'react';
import { parseType, typeOptions, writeType } from './column-type.js';

/**
 * TypeCombobox
 *
 * Args:    value: the column's type as written; dialect: the page's; enums: the page's (key, name);
 *          onCommit: the new type text; onEnter: Enter kept it (the next field); select: changes to
 *          focus the field
 * Returns: the labelled combobox and, while open, its list
 */
export function TypeCombobox({
  value,
  dialect,
  enums,
  onCommit,
  onEnter,
  select,
}: {
  value: string;
  dialect: string;
  enums: readonly { key: string; name: string }[];
  onCommit: (type: string) => void;
  onEnter?: () => void;
  select?: number | undefined;
}): ReactElement {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const saved = parseType(value);
  // The name being typed (the parameters are their own fields); undefined while not typing
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const shown = draft ?? saved.base;
  const options = open ? typeOptions(dialect, enums, draft ?? '') : [];

  useEffect(() => {
    if (select !== undefined && select > 0) {
      input.current?.focus();
      input.current?.select();
    }
  }, [select]);

  // Saves a type's name, the saved parameters and array kept when they still apply
  const keep = (name: string): void => {
    setDraft(undefined);
    setOpen(false);
    // Parameters typed with the name are its own; else the saved ones stay with the same name,
    // and go with another (an integer takes no precision), the array kept
    const typed = parseType(name);
    const own = typed.length !== '' || typed.precision !== '' || typed.array;
    const same = typed.base.toLowerCase() === saved.base.toLowerCase();
    const next = writeType(
      own ? typed : same ? { ...saved, base: typed.base } : { ...typed, array: saved.array },
    );

    if (next !== value) {
      onCommit(next);
    }
  };

  return (
    <label className="dbp-field dbp-type">
      <span className="dbp-label">Type</span>
      <input
        ref={input}
        className="dbp-input"
        role="combobox"
        aria-expanded={open && options.length > 0}
        aria-controls={`${id}-list`}
        aria-autocomplete="list"
        aria-activedescendant={
          open && options[active] !== undefined ? `${id}-${String(active)}` : undefined
        }
        value={shown}
        spellCheck={false}
        onFocus={() => {
          setOpen(true);
          setActive(0);
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          setOpen(true);
          setActive(0);
        }}
        onBlur={() => {
          if (draft !== undefined) {
            keep(draft);
          }

          setOpen(false);
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setOpen(true);
            const count = typeOptions(dialect, enums, draft ?? '').length;
            const step = event.key === 'ArrowDown' ? 1 : -1;

            if (count > 0) {
              setActive((was) => (was + step + count) % count);
            }
          } else if (event.key === 'Enter') {
            event.preventDefault();
            const option = options[active];
            // A pick from the list while typing, else the text as it is
            keep(draft !== undefined && option !== undefined ? option.name : shown);
            onEnter?.();
          } else if (event.key === 'Tab' && draft !== undefined) {
            const option = options[active];
            keep(option !== undefined && draft !== '' ? option.name : draft);
          } else if (event.key === 'Escape') {
            event.preventDefault();

            if (open) {
              setOpen(false);
            } else {
              setDraft(undefined);
            }
          }
        }}
      />
      {open && options.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label="Types" className="dbp-options">
          {options.map((option, index) => (
            <li
              key={`${option.enumKey ?? ''}${option.name}`}
              id={`${id}-${String(index)}`}
              role="option"
              aria-selected={index === active}
              className="dbp-option"
              // Picked before the field's blur would save the text typed
              onMouseDown={(event) => {
                event.preventDefault();
                keep(option.name);
              }}
            >
              <span>{option.name}</span>
              {option.enumKey !== undefined && <span className="dbp-option-kind">enum</span>}
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}
