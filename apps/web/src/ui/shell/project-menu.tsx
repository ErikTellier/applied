// The project's menu (docs/specs/whiteboard-shell.md, §2): the project's name at the top
// of the page tree, which opens one menu holding what the File tab and the desktop app's
// project menu held: Rename project (in place, as the title bar did), New project, Open, Save a
// copy, the three recent projects, Agents (its panel opened or closed), Variables (their panel), and About with the
// version, checking for updates, and restarting to install one downloaded (docs/specs/
// releases.md). New, Open, Save a copy and Recent are the desktop app's: greyed in a browser.
// "Save a version…" and "Versions…" (docs/specs/variables-and-prefabs.md, step 6) open their
// dialogs (versions.tsx), in a browser too; a version's own page, read only, offers neither.
// The menu is the lists' (list-menu.tsx), so it moves by the keyboard and closes as theirs.
import { lazy, Suspense, useState, type KeyboardEvent, type ReactElement } from 'react';
import { viewedVersion } from '../../api/versions.js';
import { DEFAULT_TITLE, MAX_TITLE_LENGTH } from '@applied/contracts/title';
import type { AppUpdate, ProjectCommand, ProjectInfo } from '../../api/project.js';
import {
  AgentsIcon,
  CheckIcon,
  NewProjectIcon,
  OpenProjectIcon,
  RenameIcon,
  SaveCopyIcon,
  SaveVersionIcon,
  UpdateIcon,
  VersionsIcon,
} from '../icons.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import { TreeMenuIcon } from './tree-icons.js';

// The versions' dialogs, loaded as one is opened: the first script does not carry them
const SaveVersionDialog = lazy(() =>
  import('./versions.js').then((module) => ({ default: module.SaveVersionDialog })),
);
const VersionsDialog = lazy(() =>
  import('./versions.js').then((module) => ({ default: module.VersionsDialog })),
);

/** What About says of the update, after the version (as File's About said it). */
export const UPDATE_WORDS: Record<AppUpdate['state'], string> = {
  unknown: 'Check for updates',
  checking: 'Checking for updates…',
  current: 'Up to date',
  downloading: 'Downloading the update…',
  ready: 'Update ready',
  failed: 'Could not check for updates: try again',
};

// How many recent projects the menu lists
const RECENT_SHOWN = 3;

/**
 * ProjectMenuProps
 *
 * Usage:  what the project's menu takes: the project's name, whether the board is shown (the
 * name waits for it), the desktop app's project (its recent projects, version and update; none
 * or `desktop: false` in a browser), and what its items do: a new name saved (rejects when
 * refused), a command handed to the desktop app (projectCommand), the agents' panel opened or
 * closed (and whether it is open, its item checked then).
 */
export interface ProjectMenuProps {
  project: string;
  ready?: boolean;
  desktop?: ProjectInfo | undefined;
  onRename?: ((name: string) => Promise<void>) | undefined;
  onCommand?: ((command: ProjectCommand, path?: string) => void) | undefined;
  agentsOpen?: boolean;
  onAgents?: (() => void) | undefined;
  onVariables?: (() => void) | undefined;
}

/**
 * ProjectMenu
 *
 * Args:    see ProjectMenuProps
 * Returns: the project's name, a button opening the menu; while renaming, a field
 *          in its place (Enter or leaving saves, Escape gives back the name before)
 */
export function ProjectMenu({
  project,
  ready = true,
  desktop,
  onRename,
  onCommand,
  agentsOpen = false,
  onAgents,
  onVariables,
}: ProjectMenuProps): ReactElement {
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const [renaming, setRenaming] = useState(false);
  // The versions' dialog open, if one
  const [versions, setVersions] = useState<'save' | 'list'>();
  const name = ready ? project || DEFAULT_TITLE : 'Applied';
  const close = (): void => {
    setMenu(undefined);
  };

  if (renaming && onRename) {
    return (
      <div className="page-tree-project">
        <ProjectNameField
          value={project}
          onDone={(next) => {
            setRenaming(false);

            if (next !== undefined) {
              // Refused or lost: the name is given back by the engine
              onRename(next).catch(() => undefined);
            }
          }}
        />
      </div>
    );
  }

  const entries = projectEntries({
    desktop,
    agentsOpen,
    run: (what) => {
      close();
      what();
    },
    onRename:
      onRename && ready
        ? () => {
            setRenaming(true);
          }
        : undefined,
    onCommand,
    onAgents,
    onVariables,
    onVersions: viewedVersion() === undefined ? setVersions : undefined,
  });

  return (
    // The agents' panel stays open while its item is reached through this menu
    <div className="page-tree-project" data-agents-opener="">
      <button
        type="button"
        className="page-tree-project-button"
        aria-label={`Project ${name}`}
        aria-haspopup="menu"
        aria-expanded={menu !== undefined}
        disabled={!ready}
        onClick={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          setMenu(menu ? undefined : { x: box.left, y: box.bottom + 4 });
        }}
      >
        <span className="page-tree-project-name">{name}</span>
        <TreeMenuIcon />
      </button>
      {menu && <ListMenu x={menu.x} y={menu.y} label="Project" entries={entries} onClose={close} />}
      <Suspense fallback={null}>
        {versions === 'save' && (
          <SaveVersionDialog
            onClose={() => {
              setVersions(undefined);
            }}
          />
        )}
        {versions === 'list' && (
          <VersionsDialog
            onClose={() => {
              setVersions(undefined);
            }}
            onSave={() => {
              setVersions('save');
            }}
          />
        )}
      </Suspense>
    </div>
  );
}

// The menu's lines; `run` closes the menu, then does what the line says
function projectEntries({
  desktop,
  agentsOpen,
  run,
  onRename,
  onCommand,
  onAgents,
  onVariables,
  onVersions,
}: {
  desktop: ProjectInfo | undefined;
  agentsOpen: boolean;
  run: (what: () => void) => void;
  onRename: (() => void) | undefined;
  onCommand: ((command: ProjectCommand, path?: string) => void) | undefined;
  onAgents: (() => void) | undefined;
  onVariables: (() => void) | undefined;
  onVersions: ((dialog: 'save' | 'list') => void) | undefined;
}): MenuEntry[] {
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
    // The project's variables (docs/specs/variables-and-prefabs.md, item 10), where a board has them
    ...(onVariables === undefined
      ? []
      : [
          {
            kind: 'item' as const,
            label: 'Variables',
            icon: <VariablesIcon />,
            onPick: () => {
              run(() => {
                onVariables();
              });
            },
          },
        ]),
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

// The project's name edited in place: Enter or leaving keeps it (trimmed; empty or unchanged,
// nothing), Escape gives back the one before
function ProjectNameField({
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

// The Variables item's icon: a value in braces, the menu's strokes
const VariablesIcon = (): ReactElement => (
  <svg
    aria-hidden="true"
    width="16"
    height="16"
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.4"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M5 3c-1.5 0-2 .7-2 2v1.3c0 .9-.5 1.5-1.2 1.7.7.2 1.2.8 1.2 1.7V11c0 1.3.5 2 2 2M11 3c1.5 0 2 .7 2 2v1.3c0 .9.5 1.5 1.2 1.7-.7.2-1.2.8-1.2 1.7V11c0 1.3-.5 2-2 2" />
    <circle cx="8" cy="8" r="1.3" />
  </svg>
);
