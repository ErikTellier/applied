// A field of a line in an inspector (docs/specs/formulas.md, steps 3 to 5): its name, its value or formula,
// an input of a copy, a tolerance. It is kept on Enter or when it is left, and Escape gives back what it was;
// one that names lines proposes them as a cell does.
import { useState, type ReactElement } from 'react';
import { FormulaField } from './formula-field.js';

/**
 * TypedField
 *
 * Args:
 *   - label:       what the field is, shown before it
 *   - value:       what it holds; the field is made again (its key) when that changes
 *   - set:         given what is typed, once kept and other than `value`
 *   - names, worthOf: the names proposed and what each is worth, for a value or a formula
 *   - empties:     whether nothing typed is kept too: "" then, where another field takes its value back
 *   - placeholder, tip: what it says empty, and on hover
 * Returns: the field
 */
export function TypedField({
  label,
  value,
  names,
  worthOf,
  set,
  empties = false,
  placeholder,
  tip,
}: {
  label: string;
  value: string;
  names?: readonly string[];
  worthOf?: (word: string) => string | undefined;
  set: (text: string) => void;
  empties?: boolean;
  placeholder?: string | undefined;
  tip?: string;
}): ReactElement {
  const [text, setText] = useState(value);
  const keep = (): void => {
    const typed = text.trim();

    if (typed === '' && !empties) {
      setText(value);
    } else if (typed !== value) {
      set(typed);
    }
  };

  return (
    <div className="formula-field" title={tip} onBlur={keep}>
      <span aria-hidden="true">{label}</span>
      {names ? (
        <FormulaField
          value={text}
          names={names}
          {...(worthOf ? { worthOf } : {})}
          {...(placeholder === undefined ? {} : { placeholder })}
          label={label}
          onChange={setText}
          onKey={(key) => {
            if (key === 'Enter') {
              keep();
            } else if (key === 'Escape') {
              setText(value);
            }
          }}
        />
      ) : (
        <input
          aria-label={label}
          value={text}
          placeholder={placeholder}
          spellCheck={false}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={(event) => {
            event.stopPropagation();

            if (event.key === 'Enter') {
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              setText(value);
            }
          }}
        />
      )}
    </div>
  );
}
