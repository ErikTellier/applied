// The title bar (docs/specs/notebook.md, Key functionality 6): the app's mark and the project's
// name at the left, renamed in place, with its menu in the desktop app (New, Open, Save a copy,
// the recent projects, the one open marked, the others each taken off the list by its ×); the search in the middle; the saving's state at the right. A quiet grey
// strip over the ribbon.
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react';
import type { ProjectCommand, ProjectInfo } from '../api/project.js';
import { DEFAULT_TITLE } from '@applied/contracts/title';
import type { SaveState } from '../board/shell-store.js';
import { ChevronIcon, LogoIcon } from './icons.js';
import { BoardTitle } from './page-header.js';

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
 *          saving's state; ready: whether the board is shown (the name and state wait for it);
 *          onRename: saves a new name (rejects when refused), none while the board is not shown;
 *          desktop: the project's commands when the desktop app offers them (its menu then);
 *          onCommand: one picked; search: the search box, in the middle
 * Returns: the bar
 */
export function TitleBar({
  project,
  save,
  ready,
  onRename,
  desktop,
  onCommand,
  search,
}: {
  project: string;
  save: SaveState;
  ready: boolean;
  onRename?: ((name: string) => Promise<void>) | undefined;
  desktop?: ProjectInfo | undefined;
  onCommand?: ((command: ProjectCommand, path?: string) => void) | undefined;
  search?: ReactNode;
}): ReactElement {
  return (
    <header className="title-bar">
      <div className="title-bar-app">
        <span className="title-bar-logo" aria-hidden="true">
          <LogoIcon />
        </span>
        {ready && onRename ? (
          <BoardTitle
            title={project}
            onRename={onRename}
            label="Project name"
            fallback={DEFAULT_TITLE}
            heading={false}
            className="title-bar-name"
          />
        ) : (
          <span className="title-bar-name">{ready ? project : 'Applied'}</span>
        )}
        {ready && desktop?.desktop && onCommand && (
          <ProjectMenu recent={desktop.recent} onCommand={onCommand} />
        )}
      </div>
      {ready && search}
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

// The project's menu, opened by the chevron beside its name: New, Open, Save a copy, and the
// recent projects (the one open among them, first). Escape or a click outside closes it
function ProjectMenu({
  recent,
  onCommand,
}: {
  recent: ProjectInfo['recent'];
  onCommand: (command: ProjectCommand, path?: string) => void;
}): ReactElement {
  const [open, setOpen] = useState(false);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        setOpen(false);
      }
    };
    const onDown = (event: PointerEvent): void => {
      if (!menu.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onDown, true);

    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const pick = (command: ProjectCommand, path?: string): void => {
    setOpen(false);
    onCommand(command, path);
  };

  return (
    <div ref={menu} className="project-menu">
      <button
        type="button"
        className="project-menu-button"
        aria-label="Project menu"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <ChevronIcon />
      </button>
      {open && (
        <div role="menu" aria-label="Project" className="project-menu-list">
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              pick('new');
            }}
          >
            New project…
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              pick('open');
            }}
          >
            Open…
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              pick('copy');
            }}
          >
            Save a copy…
          </button>
          {recent.length > 0 && (
            <div role="group" aria-label="Recent projects">
              <div className="project-menu-heading">Recent</div>
              {recent.map((entry) =>
                entry.open ? (
                  <div
                    key={entry.path}
                    role="menuitem"
                    aria-disabled="true"
                    aria-current="true"
                    title={entry.path}
                    className="project-menu-open"
                  >
                    {entry.name}
                    <span className="project-menu-note">Open</span>
                  </div>
                ) : (
                  <div key={entry.path} className="project-menu-recent">
                    <button
                      type="button"
                      role="menuitem"
                      title={entry.path}
                      onClick={() => {
                        pick('recent', entry.path);
                      }}
                    >
                      {entry.name}
                    </button>
                    <button
                      type="button"
                      className="project-menu-forget"
                      aria-label={`Remove ${entry.name} from the list`}
                      title="Remove from the list (the file stays)"
                      onClick={() => {
                        onCommand('forget', entry.path);
                      }}
                    >
                      ×
                    </button>
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
