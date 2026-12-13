// The side panel's fields (docs/specs/database-editor.md, item 12): a text field that saves once
// per field (on Enter or when it loses the focus, never at each key, so typing a name is one undo
// step), Escape putting back what was there; a switch; the colour swatches; and the hook that
// renders the panel again when the engine says the selection or a selected object changed.
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
  type RefObject,
} from 'react';
import type { DatabaseEditing } from '../../diagrams/database-model.js';
import { COLORS } from '../inspector.js';

/**
 * useEditingVersion
 *
 * Args:    editing: the engine's Database editing, or undefined
 * Returns: a number that changes each time the engine reports a change of the selection or of a
 *          selected object, so a component reading `editing` renders again
 */
export function useEditingVersion(editing: DatabaseEditing | undefined): number {
  const [version, setVersion] = useState(0);

  useEffect(
    () =>
      editing?.watch(() => {
        setVersion((was) => was + 1);
      }),
    [editing],
  );

  return version;
}

/**
 * TextField
 *
 * Args:    label: its name, shown above it; value: what is saved; onCommit: the new text, called
 *          once when it is kept (Enter or blur) and differs; validate: an error for a text that is
 *          refused (shown under the field, nothing saved); onEnter / onEscape: after Enter kept it,
 *          or Escape put it back; select: a number that, when it changes, focuses the field and
 *          selects its text; inputRef: the input, for the keys that move between fields
 * Returns: the labelled field
 */
export function TextField({
  label,
  value,
  onCommit,
  validate,
  onEnter,
  onEscape,
  onKeyDown,
  disabled = false,
  placeholder,
  select,
  inputRef,
  className,
}: {
  label: string;
  value: string;
  onCommit: (text: string) => void;
  validate?: (text: string) => string | undefined;
  onEnter?: () => void;
  onEscape?: () => void;
  onKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  disabled?: boolean;
  placeholder?: string | undefined;
  select?: number | undefined;
  inputRef?: RefObject<HTMLInputElement | null>;
  className?: string;
}): ReactElement {
  const own = useRef<HTMLInputElement>(null);
  const ref = inputRef ?? own;
  // The text being written; undefined while the field shows the saved value
  const [draft, setDraft] = useState<string | undefined>(undefined);
  const shown = draft ?? value;
  const error = draft === undefined ? undefined : validate?.(draft);

  useEffect(() => {
    if (select !== undefined && select > 0) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [select, ref]);

  const commit = (): boolean => {
    if (draft === undefined) {
      return true;
    }

    if (validate?.(draft) !== undefined) {
      return false;
    }

    if (draft !== value) {
      onCommit(draft);
    }

    setDraft(undefined);
    return true;
  };

  return (
    <label className={`dbp-field${className === undefined ? '' : ` ${className}`}`}>
      <span className="dbp-label">{label}</span>
      <input
        ref={ref}
        className="dbp-input"
        value={shown}
        disabled={disabled}
        placeholder={placeholder}
        aria-invalid={error === undefined ? undefined : true}
        spellCheck={false}
        onChange={(event) => {
          setDraft(event.target.value);
        }}
        onBlur={() => {
          // A refused text is dropped when the field is left: the saved one shows again
          if (!commit()) {
            setDraft(undefined);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault();

            if (commit()) {
              onEnter?.();
            }
          } else if (event.key === 'Escape') {
            event.preventDefault();
            setDraft(undefined);
            onEscape?.();
          } else {
            onKeyDown?.(event);
          }
        }}
      />
      {error !== undefined && (
        <span className="dbp-error" role="alert">
          {error}
        </span>
      )}
    </label>
  );
}

/**
 * Switch
 *
 * Args:    label: its name; on: its state; onToggle: pressed; disabled: greyed, with why in title
 * Returns: a button pressed while on, the design's segment
 */
export function Switch({
  label,
  on,
  onToggle,
  disabled = false,
  title,
}: {
  label: string;
  on: boolean;
  onToggle: () => void;
  disabled?: boolean;
  title?: string;
}): ReactElement {
  return (
    <button
      type="button"
      className="dbp-switch"
      aria-pressed={on}
      disabled={disabled}
      title={title ?? label}
      onClick={onToggle}
    >
      {label}
    </button>
  );
}

/**
 * Swatches
 *
 * Args:    value: the colour's index in BRICK_COLORS; onPick: a colour picked
 * Returns: the palette's swatches, the one in use ringed
 */
export function Swatches({
  value,
  onPick,
}: {
  value: number | undefined;
  onPick: (color: number) => void;
}): ReactElement {
  return (
    <div className="dbp-field">
      <span className="dbp-label" id="dbp-colour">
        Colour
      </span>
      <div role="group" aria-labelledby="dbp-colour" className="dbp-swatches">
        {COLORS.map(({ name, color }, index) => (
          <button
            key={name}
            type="button"
            className="dbp-swatch"
            aria-label={name}
            aria-pressed={value === index}
            title={name}
            style={{ background: color, color }}
            onClick={() => {
              onPick(index);
            }}
          />
        ))}
      </div>
    </div>
  );
}

/**
 * Select
 *
 * Args:    label: its name; value: the option chosen; options: value and text of each; onPick
 * Returns: the labelled native list, saved as soon as picked
 */
export function Select({
  label,
  value,
  options,
  onPick,
  disabled = false,
}: {
  label: string;
  value: string;
  options: readonly { value: string; text: string }[];
  onPick: (value: string) => void;
  disabled?: boolean;
}): ReactElement {
  return (
    <label className="dbp-field">
      <span className="dbp-label">{label}</span>
      <select
        className="dbp-input"
        value={value}
        disabled={disabled}
        onChange={(event) => {
          onPick(event.target.value);
        }}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.text}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * reorderIndex
 *
 * Args:    from: the dragged item's index; over: the index of the item it is over; after:
 *          whether it is over that item's lower half
 * Returns: the dragged item's index once moved (among the items without it)
 */
export function reorderIndex(from: number, over: number, after: boolean): number {
  const target = after ? over + 1 : over;

  return target > from ? target - 1 : target;
}
