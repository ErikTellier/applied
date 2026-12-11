// The page's header (docs/specs/notebook.md, Key functionality 5 and 6): its title at the page's
// top left, over the board, underlined as OneNote's, renamed in place. Below it, while the view is
// in a portal, the levels it went through (docs/specs/portals.md), until page cards replace
// portals. At the page's top right, Back (while it leads somewhere of the notebook) and the
// button showing the lists again once hidden.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { DEFAULT_PAGE_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Crumb } from '../board/shell-store.js';
import { Crumbs } from './crumbs.js';
import { ChevronIcon } from './icons.js';

/**
 * PageHeader
 *
 * Args:    title: the page's; created: when it was made, as the API gives it; onRename: saves a new one (rejects when refused); canBack, onBack:
 *          whether Back leads somewhere, and going there; listsHidden, onToggleLists: the lists
 *          hidden, and showing or hiding them; path: the portals the view is in; onGo: goes back
 *          to a level
 * Returns: the header, and the page's buttons at its top right
 */
export function PageHeader({
  title,
  created,
  onRename,
  canBack,
  onBack,
  listsHidden,
  onToggleLists,
  path,
  onGo,
}: {
  title: string;
  created: string;
  onRename: (title: string) => Promise<void>;
  canBack: boolean;
  onBack: () => void;
  listsHidden: boolean;
  onToggleLists: () => void;
  path: Crumb[];
  onGo: (space: number) => void;
}): ReactElement {
  return (
    <>
      <div className="page-header">
        <BoardTitle title={title} onRename={onRename} />
        {createdOn(created) !== '' && <p className="page-date">{createdOn(created)}</p>}
        <Crumbs path={path} onGo={onGo} />
      </div>
      <div className="page-buttons">
        <button
          type="button"
          className="page-button"
          aria-pressed={listsHidden}
          title={listsHidden ? 'Show the lists (Ctrl+Shift+H)' : 'Hide the lists (Ctrl+Shift+H)'}
          onClick={onToggleLists}
        >
          {listsHidden ? 'Show lists' : 'Hide lists'}
        </button>
        {canBack && (
          <button type="button" className="page-button" title="Back (Alt+Left)" onClick={onBack}>
            <span className="page-back-icon" aria-hidden="true">
              <ChevronIcon />
            </span>
            Back
          </button>
        )}
      </div>
    </>
  );
}

/**
 * createdOn
 *
 * Args:    created: a page's creation time in UTC, as the API gives it ("2026-12-11T09:30:00.000Z",
 *          or without its zone)
 * Returns: its day, as the header shows it ("11 December 2026"); empty when it is not a time
 */
export function createdOn(created: string): string {
  const iso = created.replace(' ', 'T');
  const time = new Date(iso.endsWith('Z') ? iso : `${iso}Z`);

  return created === '' || Number.isNaN(time.getTime())
    ? ''
    : time.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

/**
 * BoardTitle
 *
 * Args:    title: the page's; onRename: saves a new one; label, fallback: the field's name, and
 *          what an empty title shows; heading: whether it is the page's heading (h1)
 * Returns: the title, a button; pressed, a field of the same size, all of it selected: Enter or
 * leaving it saves (trimmed; an empty title gives back the one before), Escape gives back the one
 * before
 */
export function BoardTitle({
  title,
  onRename,
  label = 'Page title',
  fallback = DEFAULT_PAGE_TITLE,
  heading = true,
  className = 'board-title',
}: {
  title: string;
  onRename: (title: string) => Promise<void>;
  label?: string;
  fallback?: string;
  heading?: boolean;
  className?: string;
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
        className={`${className} board-title-field`}
        aria-label={label}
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

  const button = (
    <button
      type="button"
      className={className}
      title={`Rename: ${label.toLowerCase()}`}
      onClick={() => {
        setDraft(title);
      }}
    >
      {title === '' ? fallback : title}
    </button>
  );

  return heading ? <h1 className="board-title-heading">{button}</h1> : button;
}
