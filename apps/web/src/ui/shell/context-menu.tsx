// The board's context menu (docs/specs/whiteboard-shell.md, Key functionality 6): opened by a
// right-click on the board (the engine selects the object under the pointer first and sets the
// shell's `contextMenu`) or by the selection bar's "More". On a selection: Cut, Copy, Paste,
// Duplicate · Select layer (what lay under the right-click, docs/specs/variables-and-prefabs.md,
// item 4) · Bring to front, Send to back and the Order submenu · Group or Ungroup, Lock or
// Unlock, Hide or Show, and Rename from a row of the layers · Copy look, Paste look ·
// Move to a new page · Delete, in red. On the empty board: Paste, Select all, Zoom to fit, Show
// or Hide rulers. Each with its key on the right, as the engine's keys
// have it. Drawn by the lists' menu
// (list-menu.tsx): its keyboard, its submenus, kept inside the window, the browser's own menu
// never shown over it.
import type { ReactElement } from 'react';
import { constantsIn } from '../../board/block-pointing.js';
import type { BoardEngine } from '../../board/board-engine.js';
import type { ShownInspector } from '../../board/inspector-state.js';
import type { ContextMenuAt } from '../../board/shell-store.js';
import type { StackCommand } from '../../board/stacking.js';
import { ORDER_ENTRIES } from '../inspector/index.js';
import { HideIcon, RenameIcon, ShowIcon } from '../icons.js';
import { ListMenu, type MenuEntry } from '../list-menu.js';
import { kindOfObject } from './layers-row.js';
import {
  ConstantIcon,
  CopyLookIcon,
  LinkIcon,
  CopyMenuIcon,
  CutMenuIcon,
  DeleteMenuIcon,
  DuplicateMenuIcon,
  FrontIcon,
  GroupIcon,
  LockMenuIcon,
  NewPageMenuIcon,
  OrderMenuIcon,
  PrefabMenuIcon,
  PasteIcon,
  PasteLookIcon,
  RulersIcon,
  SelectAllIcon,
  SendBackIcon,
  TidyIcon,
  UngroupIcon,
  UnlockMenuIcon,
  ZoomFitIcon,
} from './selection-icons.js';

/**
 * ContextMenuEngine
 *
 * Usage:  what the menu uses of the engine (the engine itself fits).
 */
export type ContextMenuEngine = Pick<
  BoardEngine,
  | 'cut'
  | 'copy'
  | 'paste'
  | 'duplicate'
  | 'stack'
  | 'stackable'
  | 'group'
  | 'tidy'
  | 'ungroup'
  | 'toggleLock'
  | 'toggleHide'
  | 'portalAction'
  | 'prefabs'
  | 'removeSelected'
  | 'selectAll'
  | 'selectLayer'
  | 'fitAll'
  | 'copyLook'
  | 'objectLink'
  | 'pasteLook'
  | 'lookHeld'
  | 'toggleRulers'
  | 'closeContextMenu'
  | 'focus'
  | 'blocks'
>;

/**
 * ContextMenuProps
 *
 * Usage:  the menu's inputs.
 *   - engine: the board's engine (ContextMenuEngine)
 *   - at:     where it opens and on what (the shell's `contextMenu`)
 *   - state:  what the inspector shows (`engine.inspector`): Group or Ungroup, Lock or Unlock
 *   - clipboard: the system clipboard, the browser's by default (a test gives its own)
 *   - rulers: whether the rulers are shown
 */
export interface ContextMenuProps {
  engine: ContextMenuEngine;
  at: ContextMenuAt;
  state: ShownInspector | undefined;
  clipboard?: Pick<Clipboard, 'readText' | 'writeText'>;
  /** Whether the rulers are shown (the shell's `rulers`): the board's entry hides or shows them. */
  rulers?: boolean | undefined;
}

/**
 * ContextMenu
 *
 * Args:    see ContextMenuProps
 * Returns: the menu at its place; a pick runs its command and closes it, the keyboard back on
 *          the board
 */
export function ContextMenu({
  engine,
  at,
  state,
  clipboard = navigator.clipboard,
  rulers = false,
}: ContextMenuProps): ReactElement {
  const close = (): void => {
    engine.closeContextMenu();
    engine.focus();
  };
  const pick = (run: () => void) => (): void => {
    close();
    run();
  };
  const item = (
    label: string,
    icon: ReactElement,
    shortcut: string,
    run: () => void,
    more: { danger?: boolean; disabled?: boolean } = {},
  ): MenuEntry => ({
    kind: 'item',
    label,
    icon,
    shortcut: shortcut.replaceAll('+', ' '),
    keys: shortcut,
    onPick: pick(run),
    ...more,
  });

  const toClipboard = (text: string | undefined): void => {
    if (text !== undefined) {
      void clipboard.writeText(text).catch(() => undefined);
    }
  };
  // Pasted where the right-click was: the engine pastes under the pointer
  const paste = item('Paste', <PasteIcon />, 'Ctrl+V', () => {
    void clipboard
      .readText()
      .then((text) => {
        if (text !== '') {
          engine.paste(text);
        }
      })
      .catch(() => undefined);
  });

  const entries: MenuEntry[] =
    at.on === 'board'
      ? [
          paste,
          item('Select all', <SelectAllIcon />, 'Ctrl+A', engine.selectAll),
          item('Zoom to fit', <ZoomFitIcon />, 'Shift+1', engine.fitAll),
          { kind: 'separator' },
          item(
            rulers ? 'Hide rulers' : 'Show rulers',
            <RulersIcon />,
            'Ctrl+Alt+R',
            engine.toggleRulers,
          ),
        ]
      : selectionEntries(engine, state, item, paste, toClipboard, at.onRename);

  // What lay under the right-click, the front first: one picked becomes the selection
  if (at.layers && at.layers.length > 1) {
    const submenu = at.layers.map((layer): MenuEntry => {
      const kind = kindOfObject(layer.kind);
      const Icon = kind.icon;
      return {
        kind: 'item',
        label: layer.label === '' ? kind.name : layer.label,
        icon: <Icon />,
        onPick: pick(() => {
          engine.selectLayer(layer.key);
        }),
      };
    });
    entries.splice(
      at.on === 'board' ? 1 : 4,
      0,
      { kind: 'separator' },
      {
        kind: 'item',
        label: 'Select layer',
        icon: <SelectAllIcon />,
        submenu,
      },
    );
  }

  return (
    <ListMenu
      x={at.x}
      y={at.y}
      label={at.on === 'board' ? 'Board' : 'Selection'}
      entries={entries}
      onClose={close}
    />
  );
}

// A menu item made: its label, icon, key, what it runs, whether it deletes or is disabled
type Item = (
  label: string,
  icon: ReactElement,
  shortcut: string,
  run: () => void,
  more?: { danger?: boolean; disabled?: boolean },
) => MenuEntry;

// The selection's entries: the order's read once, as the menu opens
function selectionEntries(
  engine: ContextMenuEngine,
  state: ShownInspector | undefined,
  item: Item,
  paste: MenuEntry,
  toClipboard: (text: string | undefined) => void,
  onRename?: () => void,
): MenuEntry[] {
  const grouping = state !== undefined && 'grouping' in state ? state.grouping : undefined;
  const locked = state !== undefined && 'locked' in state && state.locked === true;
  const hidden = state !== undefined && 'hidden' in state && state.hidden === true;
  const orderable = engine.stackable();
  const constants = constantsIn(engine.blocks);
  const link = engine.objectLink();
  const order = (command: StackCommand, icon: ReactElement): MenuEntry => {
    const entry = ORDER_ENTRIES.find((one) => one.command === command);

    return item(
      entry?.label ?? command,
      icon,
      entry?.keys ?? '',
      () => {
        engine.stack(command);
      },
      { disabled: !orderable[command] },
    );
  };

  return [
    item('Cut', <CutMenuIcon />, 'Ctrl+X', () => {
      toClipboard(engine.cut());
    }),
    item('Copy', <CopyMenuIcon />, 'Ctrl+C', () => {
      toClipboard(engine.copy());
    }),
    paste,
    item('Duplicate', <DuplicateMenuIcon />, 'Ctrl+D', engine.duplicate),
    // Pasted in a text of the project it is a link (docs/specs/one-simple-app.md, item 26)
    ...(link === undefined
      ? []
      : [
          item('Copy the link', <LinkIcon />, '', () => {
            toClipboard(link);
          }),
        ]),
    { kind: 'separator' },
    order('front', <FrontIcon />),
    order('back', <SendBackIcon />),
    {
      kind: 'item',
      label: 'Order',
      icon: <OrderMenuIcon />,
      submenu: [order('forward', <FrontIcon />), order('backward', <SendBackIcon />)],
    },
    { kind: 'separator' },
    ...(state !== undefined && 'count' in state && state.count > 1
      ? [
          item('Tidy up', <TidyIcon />, '', () => {
            void engine.tidy();
          }),
        ]
      : []),
    grouping === 'ungroup'
      ? item('Ungroup', <UngroupIcon />, 'Ctrl+Shift+G', engine.ungroup)
      : item('Group', <GroupIcon />, 'Ctrl+G', engine.group, { disabled: grouping !== 'group' }),
    locked
      ? item('Unlock', <UnlockMenuIcon />, 'Ctrl+Shift+L', engine.toggleLock)
      : item('Lock', <LockMenuIcon />, 'Ctrl+Shift+L', engine.toggleLock),
    hidden
      ? item('Show', <ShowIcon />, 'Ctrl+Shift+H', engine.toggleHide)
      : item('Hide', <HideIcon />, 'Ctrl+Shift+H', engine.toggleHide),
    ...(onRename ? [item('Rename', <RenameIcon />, 'F2', onRename)] : []),
    { kind: 'separator' },
    // A look copied from one object alone, pasted on all (docs/specs/variables-and-prefabs.md, item 7)
    item(
      'Copy look',
      <CopyLookIcon />,
      'Ctrl+Alt+C',
      () => {
        engine.copyLook();
      },
      { disabled: state === undefined || !('count' in state) || state.count !== 1 },
    ),
    item('Paste look', <PasteLookIcon />, 'Ctrl+Alt+V', engine.pasteLook, {
      disabled: !engine.lookHeld(),
    }),
    { kind: 'separator' },
    item('Move to a new page', <NewPageMenuIcon />, 'Ctrl+Alt+F', () => {
      engine.portalAction('make');
    }),
    item('Make a prefab', <PrefabMenuIcon />, 'Ctrl+Alt+K', () => {
      void engine.prefabs.make();
    }),
    // The values and formulas of the selection kept on a variables page (docs/specs/formulas-for-people.md,
    // item 51), offered when there are some
    ...(constants.length === 0
      ? []
      : [
          item(
            constants.length === 1 ? 'Make it a constant' : 'Make them constants',
            <ConstantIcon />,
            '',
            () => {
              void engine.blocks.makeConstant(constants);
            },
          ),
        ]),
    { kind: 'separator' },
    item('Delete', <DeleteMenuIcon />, 'Delete', engine.removeSelected, { danger: true }),
  ];
}
