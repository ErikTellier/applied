// The page's header (docs/specs/notebook.md, Key functionality 6): its title at the page's top
// left, over the board, underlined as OneNote's, renamed in place. Below it, while the view is in
// a portal, the levels it went through (docs/specs/portals.md), until page cards replace portals.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { Crumb } from '../board/shell-store.js';
import { Crumbs } from './crumbs.js';

/**
 * PageHeader
 *
 * Args:    title: the page's; onRename: saves a new one (rejects when refused); path: the portals
 *          the view is in; onGo: goes back to a level (0, the page)
 * Returns: the header
 */
export function PageHeader({
  title,
  onRename,
  path,
  onGo,
}: {
  title: string;
  onRename: (title: string) => Promise<void>;
  path: Crumb[];
  onGo: (space: number) => void;
}): ReactElement {
  return (
    <div className="page-header">
      <BoardTitle title={title} onRename={onRename} />
      <Crumbs path={path} onGo={onGo} />
    </div>
  );
}

/**
 * BoardTitle
 *
 * Args:    title: the page's; onRename: saves a new one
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
        aria-label="Board title"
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
        title="Rename board"
        onClick={() => {
          setDraft(title);
        }}
      >
        {title === '' ? 'Untitled page' : title}
      </button>
    </h1>
  );
}
