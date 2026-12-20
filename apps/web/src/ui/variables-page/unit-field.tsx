// The unit beside a number (docs/specs/formulas-for-people.md, items 26 and 29): in its own place, quiet until
// it is used, reached by Tab from the number. A value's is written there or with the number in one go ("12 mm");
// a result's is found by itself until another is typed over it.
import type { ReactElement } from 'react';

/**
 * UnitField
 *
 * Args:    value: the unit typed, "" for none; natural: the one found by itself, shown while none is typed;
 *          onChange: each key; onTab: Tab pressed, with Shift; onEnter, onEscape: those keys, when what is
 *          around the field does not take them; onLeave: the keyboard gone elsewhere
 * Returns: the field
 */
export function UnitField({
  value,
  natural = '',
  onChange,
  onTab,
  onEnter,
  onEscape,
  onLeave,
}: {
  value: string;
  natural?: string;
  onChange: (unit: string) => void;
  onTab: (back: boolean) => void;
  onEnter?: () => void;
  onEscape?: () => void;
  onLeave?: (to: Element | null) => void;
}): ReactElement {
  return (
    <input
      className="vp-unit-field"
      aria-label="Unit"
      title="The unit, if any: mm, kg, N·m"
      value={value}
      placeholder={natural === '' ? 'unit' : natural}
      data-natural={natural === '' ? undefined : ''}
      spellCheck={false}
      autoComplete="off"
      onFocus={(event) => {
        event.currentTarget.select();
      }}
      onChange={(event) => {
        onChange(event.target.value);
      }}
      onBlur={(event) => {
        if (document.hasFocus()) {
          onLeave?.(event.relatedTarget);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === 'Tab') {
          event.preventDefault();
          event.stopPropagation();
          onTab(event.shiftKey);
        } else if (event.key === 'Enter' && onEnter) {
          event.preventDefault();
          event.stopPropagation();
          onEnter();
        } else if (event.key === 'Escape' && onEscape) {
          event.preventDefault();
          event.stopPropagation();
          onEscape();
        }
      }}
    />
  );
}
