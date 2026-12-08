// The title card (docs/specs/interface-shell.md, Key functionality 1, 7 and 8): floating at the
// window's top left, the logo, the board's title, editable, and the saving's state.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { SaveState } from '../board/shell-store.js';
import { LogoIcon } from './icons.js';

/** What the saving's state says. */
export const SAVE_LABELS: Record<SaveState, string> = {
  saved: 'Enregistré',
  saving: 'Enregistrement…',
  offline: 'Hors ligne',
  failed: 'Modifications non enregistrées',
};

/**
 * TitleCard
 *
 * Args:    title: the board's; onRename: saves a new title (rejects when refused); save: the
 *          saving's state; ready: whether the board is shown (the title and the state wait for it)
 * Returns: the card
 */
export function TitleCard({
  title,
  onRename,
  save,
  ready,
}: {
  title: string;
  onRename: (title: string) => Promise<void>;
  save: SaveState;
  ready: boolean;
}): ReactElement {
  return (
    <header className="title-card">
      <div className="title-card-logo" aria-hidden="true">
        <LogoIcon />
      </div>
      {ready && (
        <>
          <BoardTitle title={title} onRename={onRename} />
          <p
            className={`save-state${save === 'failed' ? ' save-state-failed' : ''}`}
            aria-live="polite"
          >
            {SAVE_LABELS[save]}
          </p>
        </>
      )}
    </header>
  );
}

/**
 * BoardTitle
 *
 * Args:    title: the board's; onRename: saves a new one
 * Returns: the title, a button; pressed, a field of the same size, all of it selected: Enter or
 * leaving it saves (trimmed; an empty title gives back the one before), Escape gives back the one
 * before
 */
export function BoardTitle({
  title,
  onRename,
}: {
  title: string;
  onRename: (title: string) => Promise<void>;
}): ReactElement {
  const [draft, setDraft] = useState<string | undefined>();

  const finish = (keep: boolean): void => {
    const next = draft?.trim() ?? '';
    setDraft(undefined);

    if (keep && next !== '' && next !== title) {
      // Refused or lost: the title is given back by the engine
      onRename(next).catch(() => undefined);
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      finish(true);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      finish(false);
    }
  };

  if (draft !== undefined) {
    return (
      <input
        className="board-title board-title-field"
        aria-label="Titre du tableau"
        value={draft}
        maxLength={MAX_TITLE_LENGTH}
        size={Math.max(draft.length, 1)}
        // The field replaces the title the person just pressed: it takes the keyboard
        autoFocus
        onFocus={(event) => {
          event.currentTarget.select();
        }}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
        onBlur={() => {
          finish(true);
        }}
      />
    );
  }

  return (
    <h1 className="board-title-heading">
      <button
        type="button"
        className="board-title"
        title="Renommer le tableau"
        onClick={() => {
          setDraft(title);
        }}
      >
        {title}
      </button>
    </h1>
  );
}
