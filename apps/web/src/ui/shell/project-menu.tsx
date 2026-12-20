// The project's menu (docs/specs/whiteboard-shell.md, §2): the project's name at the top
// of the page tree, which opens one menu holding what the File tab and the desktop app's
// project menu held: Rename project (in place, as the title bar did), New project, Open, Save a
// copy, the three recent projects, the example project (docs/specs/gallery.md), Agents (its panel opened or closed), and About with the
// version, checking for updates, and restarting to install one downloaded (docs/specs/
// releases.md). New, Open, Save a copy, Recent and the example are the desktop app's: greyed in a browser.
// "Save a version…" and "Versions…" (docs/specs/variables-and-prefabs.md, step 6) open their
// dialogs (versions.tsx), in a browser too; a version's own page, read only, offers neither.
// Its lines are project-menu-list.tsx's; the menu is the lists' (list-menu.tsx), so it moves by the keyboard and closes as theirs.
import { lazy, Suspense, useState, type ReactElement } from 'react';
import { viewedVersion } from '../../api/versions.js';
import { DEFAULT_TITLE } from '@applied/contracts/title';
import type { ProjectCommand, ProjectInfo } from '../../api/project.js';
import { loadedOnce } from '../loaded.js';
import type { ProjectLines } from './project-menu-list.js';
import { TreeMenuIcon } from './tree-icons.js';

// The versions' dialogs, loaded as one is opened: the first script does not carry them
const SaveVersionDialog = lazy(() =>
  import('./versions.js').then((module) => ({ default: module.SaveVersionDialog })),
);
const VersionsDialog = lazy(() =>
  import('./versions.js').then((module) => ({ default: module.VersionsDialog })),
);

const menuList = loadedOnce(() =>
  import('./project-menu-list.js').then((module) => module.ProjectMenuList),
);
const nameField = loadedOnce(() =>
  import('./project-menu-list.js').then((module) => module.ProjectNameField),
);

/** The menu's lines and its name's field fetched, once the board is shown: both are then drawn at once. */
export async function loadProjectMenu(): Promise<void> {
  await Promise.all([menuList.load(), nameField.load()]);
}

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
        <nameField.Slot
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

  const lines: ProjectLines = {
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
    onVersions: viewedVersion() === undefined ? setVersions : undefined,
  };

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
      {menu && <menuList.Slot x={menu.x} y={menu.y} lines={lines} onClose={close} />}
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
