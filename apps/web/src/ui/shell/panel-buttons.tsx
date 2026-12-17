// The buttons of the inspector's header (docs/specs/layers-and-modes.md, items 1, 9 and 11):
// the switch between Simplified and Advanced, the one that hides the panel, and Play. The top bar has
// them while the panel is hidden, so each is drawn by one component, whichever holds it.
import type { ReactElement } from 'react';
import { InspectorIcon, SlidersIcon } from '../icons.js';
import { toggleMode, useSimplified } from './mode.js';
import { PlayIcon } from './play-icons.js';

// A press keeps the keyboard where it is: on the board, or in the text being written
const keepKeyboard = (event: { preventDefault: () => void }): void => {
  event.preventDefault();
};

/**
 * ModeSwitch
 *
 * Args:    className: the look of the buttons beside it
 * Returns: the switch, pressed in Advanced
 */
export function ModeSwitch({ className }: { className: string }): ReactElement {
  const simplified = useSimplified();

  return (
    <button
      type="button"
      className={className}
      aria-label="Advanced mode (Ctrl+Shift+A)"
      aria-pressed={!simplified}
      title={`${simplified ? 'Show every setting' : 'Show the everyday settings'} (Ctrl+Shift+A)`}
      onMouseDown={keepKeyboard}
      onClick={toggleMode}
    >
      <SlidersIcon />
    </button>
  );
}

/**
 * PlayButton
 *
 * Args:    className: the look of the buttons beside it; press: plays the screens
 * Returns: the button (docs/specs/variables-and-prefabs.md, item 34), drawn in Advanced alone by
 *          those that hold it
 */
export function PlayButton({
  className,
  press,
}: {
  className: string;
  press: () => void;
}): ReactElement {
  return (
    <button
      type="button"
      className={className}
      aria-label="Play (Ctrl+Alt+P)"
      title="Play (Ctrl+Alt+P)"
      onMouseDown={keepKeyboard}
      onClick={press}
    >
      <PlayIcon />
    </button>
  );
}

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
