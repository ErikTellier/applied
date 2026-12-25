// The button that hides or shows the panel (docs/specs/layers-and-modes.md, items 9 and 11): in the
// panel's header while it is shown, in the top bar while it is hidden, one component whichever holds it.
import type { ReactElement } from 'react';
import { InspectorIcon } from '../icons.js';

// A press keeps the keyboard where it is: on the board, or in the text being written
const keepKeyboard = (event: { preventDefault: () => void }): void => {
  event.preventDefault();
};

/**
 * InspectorButton
 *
 * Args:    className: the look of the buttons beside it; shown: whether the inspector is, which a
 *          press then hides; press: hides it or shows it
 * Returns: the button
 */
export function InspectorButton({
  className,
  shown,
  press,
}: {
  className: string;
  shown: boolean;
  press: () => void;
}): ReactElement {
  const label = `${shown ? 'Hide' : 'Show'} the inspector (Ctrl+I)`;

  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      title={label}
      onMouseDown={keepKeyboard}
      onClick={press}
    >
      <InspectorIcon />
    </button>
  );
}
