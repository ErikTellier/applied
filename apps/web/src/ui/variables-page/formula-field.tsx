// A field where a value or a formula is typed (docs/specs/variables-pages.md, item 4): the cell
// being changed, and the field at the end of each section. While a name is typed, the lines' names
// and the functions that fit are proposed under it: the arrows choose one, Tab takes it. Enter,
// Escape and Tab are told to the page, which keeps or gives up what was typed.
import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
  type ReactElement,
  type ReactNode,
} from 'react';
import { applyProposal, proposals } from './cells.js';

/**
 * FormulaFieldProps
 *
 * Usage:  value: what is typed; names: the lines' names that may be read; onChange: each key;
 * onKey: Enter, Escape or Tab (with Shift) when no proposal takes it; label: what a reader names
 * it; placeholder: what it says empty; autoFocus: focused when shown, its text selected unless
 * selectOnFocus is false (the field at the end of a section, whose text is typed on); worthOf: what a name
 * proposed is worth now, on its right; inked: the text drawn under the field's own, its names coloured;
 * insertRef: given what puts a name where the caret is.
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
  worthOf?: (word: string) => string | undefined;
  inked?: ReactNode;
  insertRef?: RefObject<((name: string) => void) | undefined>;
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
  worthOf,
  inked,
  insertRef,
}: FormulaFieldProps): ReactElement {
  const input = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(value.length);
  const [chosen, setChosen] = useState(0);
  const [closed, setClosed] = useState(false);
  const list = useId();
  const proposal = proposals(value, caret, names);
  const [focused, setFocused] = useState(false);
  const open = focused && !closed && proposal.words.length > 0;

  const under = useRef<HTMLSpanElement>(null);
  const put = (next: { text: string; caret: number }): void => {
    onChange(next.text);
    setCaret(next.caret);
    setChosen(0);
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true });
      input.current?.setSelectionRange(next.caret, next.caret);
    });
  };

  const take = (word: string): void => {
    put(applyProposal(value, proposal, word));
  };

  useEffect(() => {
    if (insertRef) {
      insertRef.current = (name) => {
        const start = input.current?.selectionStart ?? value.length;
        const end = input.current?.selectionEnd ?? start;
        put({ text: value.slice(0, start) + name + value.slice(end), caret: start + name.length });
        setClosed(true);
      };
    }
  });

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
      {inked !== undefined && (
        <span className="vp-inked" ref={under} aria-hidden="true">
          {inked}
        </span>
      )}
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
          setFocused(true);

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
        onScroll={(event) => {
          if (under.current) {
            under.current.scrollLeft = event.currentTarget.scrollLeft;
          }
        }}
        onBlur={() => {
          setFocused(false);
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
              <span>{word}</span>
              {worthOf?.(word) !== undefined && <span className="vp-worth">{worthOf(word)}</span>}
            </li>
          ))}
        </ul>
      )}
    </span>
  );
}
