// The title bar (docs/specs/notebook.md, Key functionality 6): the app's mark and the project's
// name at the left, the saving's state at the right. A quiet grey strip over the ribbon; the
// search and the project's menu come with the project file (its step 4).
import type { ReactElement } from 'react';
import type { SaveState } from '../board/shell-store.js';
import { LogoIcon } from './icons.js';

/** What the saving's state says. */
export const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Saved',
  saving: 'Saving…',
  offline: 'Offline',
  failed: 'Changes not saved',
};

/**
 * TitleBar
 *
 * Args:    project: the project's name (the board's title until projects come); save: the
 *          saving's state; ready: whether the board is shown (the name and state wait for it)
 * Returns: the bar
 */
export function TitleBar({
  project,
  save,
  ready,
}: {
  project: string;
  save: SaveState;
  ready: boolean;
}): ReactElement {
  return (
    <header className="title-bar">
      <div className="title-bar-app">
        <span className="title-bar-logo" aria-hidden="true">
          <LogoIcon />
        </span>
        <span className="title-bar-name">{ready ? project : 'Applied'}</span>
      </div>
      {ready && (
        <p
          className={`save-state${save === 'failed' ? ' save-state-failed' : ''}`}
          aria-live="polite"
        >
          {SAVE_LABELS[save]}
        </p>
      )}
    </header>
  );
}
