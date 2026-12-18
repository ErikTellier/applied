// A field where a value or a formula is typed (docs/specs/variables-pages.md, item 4): the cell
// being changed, and the field at the end of each section. While a name is typed, the lines' names
// and the functions that fit are proposed under it: the arrows choose one, Tab takes it. Enter,
// Escape and Tab are told to the page, which keeps or gives up what was typed.
import { useId, useRef, useState, type KeyboardEvent, type ReactElement } from 'react';
import { applyProposal, proposals } from './cells.js';

/**
 * FormulaFieldProps
 *
 * Usage:  value: what is typed; names: the lines' names that may be read; onChange: each key;
 * onKey: Enter, Escape or Tab (with Shift) when no proposal takes it; label: what a reader names
 * it; placeholder: what it says empty; autoFocus: focused when shown, its text selected unless
 * selectOnFocus is false (the field at the end of a section, whose text is typed on).
 */
export interface FormulaFieldProps {
  value: string;
  names: readonly string[];
  onChange: (value: string) => void;
  onKey: (key: 'Enter' | 'Escape' | 'Tab', back: boolean) => void;
  label: string;
  placeholder?: string;
  autoFocus?: boolean;
  selectOnFocus?: boolean;
  className?: string;
  testId?: string;
}

/**
 * FormulaField
 *
 * Args:    props: FormulaFieldProps
 * Returns: the field, with what it proposes
 */
export function FormulaField({
  value,
  names,
  onChange,
  onKey,
  label,
  placeholder,
  autoFocus,
  selectOnFocus,
  className,
  testId,
}: FormulaFieldProps): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(value.length);
  const [chosen, setChosen] = useState(0);
  const [closed, setClosed] = useState(false);
  const list = useId();
  const proposal = proposals(value, caret, names);
  const open = !closed && proposal.words.length > 0;

  const take = (word: string): void => {
    const put = applyProposal(value, proposal, word);
    onChange(put.text);
    setCaret(put.caret);
    setChosen(0);
    requestAnimationFrame(() => {
      input.current?.setSelectionRange(put.caret, put.caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    // The page's keys are not the field's
    event.stopPropagation();

    if (open && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setChosen((chosen + step + proposal.words.length) % proposal.words.length);
      return;
    }

    if (open && event.key === 'Tab' && !event.shiftKey) {
      event.preventDefault();
      take(proposal.words[chosen] ?? '');
      return;
    }

    if (open && event.key === 'Escape') {
      event.preventDefault();
      setClosed(true);
      return;
    }

    if (event.key === 'Enter' || event.key === 'Escape' || event.key === 'Tab') {
      event.preventDefault();
      onKey(event.key, event.shiftKey);
    }
  };

  return (
    <span className={`vp-field ${className ?? ''}`}>
      <input
        ref={input}
        type="text"
        value={value}
        aria-label={label}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        aria-controls={list}
        aria-autocomplete="list"
        data-testid={testId}
        autoFocus={autoFocus}
        onFocus={(event) => {
          if (autoFocus && selectOnFocus !== false) {
            event.currentTarget.select();
          }
        }}
        onChange={(event) => {
          onChange(event.target.value);
          setCaret(event.target.selectionStart ?? event.target.value.length);
          setChosen(0);
          setClosed(false);
        }}
        onSelect={(event) => {
          setCaret(event.currentTarget.selectionStart ?? 0);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          setClosed(true);
        }}
      />
      {open && (
        <ul className="vp-proposals" id={list} role="listbox" aria-label="Names and functions">
          {proposal.words.map((word, at) => (
            <li
              key={word}
              role="option"
              aria-selected={at === chosen}
              onPointerDown={(event) => {
                // Taken before the field loses the focus
                event.preventDefault();
                take(word);
              }}
            >
              {word}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
