// The lines of the project's menu and the field that renames it (project-menu.tsx), apart from it: the menu opens at a click, so a
// whiteboard's first script carries only its button, and this comes once the board is shown.
import { useState, type KeyboardEvent, type ReactElement } from 'react';
import { MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { AppUpdate, ProjectCommand, ProjectInfo } from '../../api/project.js';
import { SESSION_KEY, sessionCommand, toggleSession } from '../../session/commands.js';
import { openSessions } from '../../session/open.js';
import {
  AgentsIcon,
  NewProjectIcon,
  OpenProjectIcon,
  RecordIcon,
  SaveCopyIcon,
  SessionsIcon,
  UpdateIcon,
} from '../action-icons.js';
import { openShortcuts } from './shortcuts-open.js';
import { CheckIcon, Icon, RenameIcon } from '../icons.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';

// A drone, the product of the example project: Open the example
const ExampleIcon = (): ReactElement => (
  <Icon>
    <path d="M8 8h4v4H8zM8 8L5 5M12 8l3-3M8 12l-3 3M12 12l3 3" />
    <circle cx="5" cy="5" r="2" />
    <circle cx="15" cy="5" r="2" />
    <circle cx="5" cy="15" r="2" />
    <circle cx="15" cy="15" r="2" />
  </Icon>
);

// A flag on a pole: a version of the project saved (docs/specs/variables-and-prefabs.md, step 6)
const SaveVersionIcon = (): ReactElement => (
  <Icon>
    <path d="M5.5 17.5v-14" />
    <path d="M5.5 4h9l-2 3 2 3h-9" />
  </Icon>
);

// A clock turned back: the project's versions, gone back to
const VersionsIcon = (): ReactElement => (
  <Icon>
    <path d="M3.8 10a6.2 6.2 0 1 0 1.9-4.5" />
    <path d="M3.5 3.5v3h3" />
    <path d="M10 6.8V10l2.2 1.6" />
  </Icon>
);

// A keyboard: the list of shortcuts
const KeysIcon = (): ReactElement => (
  <Icon>
    <path d="M3 5.5h14v9H3zM6 8.5h.01M10 8.5h.01M14 8.5h.01M7 11.5h6" />
  </Icon>
);

/** What About says of the update, after the version (as File's About said it). */
const UPDATE_WORDS: Record<AppUpdate['state'], string> = {
  unknown: 'Check for updates',
  checking: 'Checking for updates…',
  current: 'Up to date',
  downloading: 'Downloading the update…',
  ready: 'Update ready',
  failed: 'Could not check for updates: try again',
};

// How many recent projects the menu lists
const RECENT_SHOWN = 3;

/** What the menu's lines need of the project, and what they do; `run` closes the menu first. */
export interface ProjectLines {
  desktop: ProjectInfo | undefined;
  agentsOpen: boolean;
  run: (what: () => void) => void;
  onRename: (() => void) | undefined;
  onCommand: ((command: ProjectCommand, path?: string) => void) | undefined;
  onAgents: (() => void) | undefined;
  onVersions: ((dialog: 'save' | 'list') => void) | undefined;
}

/**
 * ProjectMenuList
 *
 * Args:    x, y: the menu's corner in the window; lines: see ProjectLines; onClose: the menu left
 * Returns: the project's menu, open
 */
export function ProjectMenuList({
  x,
  y,
  lines,
  onClose,
}: {
  x: number;
  y: number;
  lines: ProjectLines;
  onClose: () => void;
}): ReactElement {
  return <ListMenu x={x} y={y} label="Project" entries={projectEntries(lines)} onClose={onClose} />;
}

// The menu's lines; `run` closes the menu, then does what the line says
function projectEntries({
  desktop,
  agentsOpen,
  run,
  onRename,
  onCommand,
  onAgents,
  onVersions,
}: ProjectLines): MenuEntry[] {
  const app = desktop?.desktop === true && onCommand !== undefined ? desktop : undefined;
  const command = (what: ProjectCommand, path?: string) => (): void => {
    run(() => {
      onCommand?.(what, path);
    });
  };
  const separator: MenuEntry = { kind: 'separator' };
  const recent = (desktop?.recent ?? []).slice(0, RECENT_SHOWN);
  const entries: MenuEntry[] = [
    {
      kind: 'item',
      label: 'Rename project',
      icon: <RenameIcon />,
      disabled: onRename === undefined,
      onPick: () => {
        run(() => {
          onRename?.();
        });
      },
    },
    separator,
    {
      kind: 'item',
      label: 'New project…',
      icon: <NewProjectIcon />,
      disabled: app === undefined,
      onPick: command('new'),
    },
    {
      kind: 'item',
      label: 'Open…',
      icon: <OpenProjectIcon />,
      disabled: app === undefined,
      onPick: command('open'),
    },
    {
      kind: 'item',
      label: 'Save a copy…',
      icon: <SaveCopyIcon />,
      disabled: app === undefined,
      onPick: command('copy'),
    },
    {
      kind: 'item',
      label: 'Recent',
      disabled: app === undefined || recent.length === 0,
      submenu: recent.map((entry) => ({
        kind: 'item',
        label: entry.name,
        // The project open is marked, and opening it again does nothing
        ...(entry.open === true ? { shortcut: 'Open', disabled: true } : {}),
        onPick: command('recent', entry.path),
      })),
    },
    {
      kind: 'item',
      label: 'Open the example',
      icon: <ExampleIcon />,
      disabled: app === undefined,
      onPick: command('example'),
    },
    separator,
    {
      kind: 'item',
      label: 'Save a version…',
      icon: <SaveVersionIcon />,
      disabled: onVersions === undefined,
      onPick: () => {
        run(() => {
          onVersions?.('save');
        });
      },
    },
    {
      kind: 'item',
      label: 'Versions…',
      icon: <VersionsIcon />,
      disabled: onVersions === undefined,
      onPick: () => {
        run(() => {
          onVersions?.('list');
        });
      },
    },
    separator,
    {
      kind: 'item',
      label: 'Agents',
      icon: <AgentsIcon />,
      ...(agentsOpen ? { shortcut: '✓' } : {}),
      disabled: onAgents === undefined,
      onPick: () => {
        run(() => {
          onAgents?.();
        });
      },
    },
    separator,
    {
      kind: 'item',
      label: 'Keyboard shortcuts',
      icon: <KeysIcon />,
      shortcut: 'Ctrl+/',
      keys: 'Ctrl+/',
      onPick: () => {
        run(() => {
          void openShortcuts();
        });
      },
    },
    separator,
    {
      kind: 'item',
      label: sessionCommand(),
      icon: <RecordIcon />,
      shortcut: SESSION_KEY,
      keys: SESSION_KEY,
      onPick: () => {
        run(toggleSession);
      },
    },
    {
      kind: 'item',
      label: 'Recorded sessions…',
      icon: <SessionsIcon />,
      onPick: () => {
        run(openSessions);
      },
    },
  ];

  // About: the desktop app's version, a check for updates, and the update once downloaded
  if (app?.version !== undefined) {
    const update = app.update;
    const state = update?.state ?? 'unknown';
    entries.push(separator, {
      kind: 'item',
      label: `Applied ${app.version}: ${UPDATE_WORDS[state]}`,
      icon: <UpdateIcon />,
      disabled: state === 'checking' || state === 'downloading',
      onPick: command('check'),
    });

    if (state === 'ready' && update?.version !== undefined) {
      entries.push({
        kind: 'item',
        label: `Restart to update to ${update.version}`,
        icon: <CheckIcon />,
        onPick: command('update'),
      });
    }
  }

  return entries;
}

/**
 * ProjectNameField
 *
 * Args:    value: the project's name; onDone: told the new one, undefined for none
 * Returns: the name edited in place: Enter or leaving keeps it (trimmed; empty or unchanged, nothing),
 *          Escape gives back the one before
 */
export function ProjectNameField({
  value,
  onDone,
}: {
  value: string;
  onDone: (value: string | undefined) => void;
}): ReactElement {
  const [draft, setDraft] = useState(value);
  // Escape or Enter ends it once: the blur that follows changes nothing
  const [done, setDone] = useState(false);
  const finish = (keep: boolean): void => {
    if (done) {
      return;
    }

    setDone(true);
    const next = draft.trim();
    onDone(keep && next !== '' && next !== value ? next : undefined);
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

  return (
    <input
      className="page-tree-rename page-tree-project-field"
      aria-label="Project name"
      value={draft}
      maxLength={MAX_TITLE_LENGTH}
      // The field replaces the name the person asked to rename: it takes the keyboard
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
