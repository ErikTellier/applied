// The keys of the app, as the list of shortcuts shows them (docs/specs/one-simple-app.md, item 33). A command's
// key is read from the commands' own table (commands.ts); the keys that are no command's are written once below.
// A unit test reads the keys the code listens to, and fails when one of them is not in this list.
import { FIXED, RIBBON_COMMANDS, type RibbonCommand } from './commands.js';

/** A line of the list: what is done, and the keys that do it, each as "Ctrl+Shift+G". */
interface Shortcut {
  name: string;
  keys: readonly string[];
}

/** A group of the list: its title and its lines. */
export interface ShortcutGroup {
  title: string;
  lines: readonly Shortcut[];
}

// The keys that no command of the table has, by the group they are shown in
const OTHERS: Readonly<Record<string, readonly Shortcut[]>> = {
  'Find and go': [
    { name: 'Find a command or a page', keys: ['Ctrl+K'] },
    { name: 'Search the pages and their objects', keys: ['Ctrl+F'] },
    { name: 'Everything one can add', keys: ['/'] },
    { name: 'Add a page under this one', keys: ['Ctrl+Alt+N'] },
  ],
  View: [
    { name: 'Zoom to 100%', keys: ['Shift+0'] },
    { name: 'Zoom in, zoom out', keys: ['Ctrl++', 'Ctrl+-'] },
    { name: 'Show or hide the rulers', keys: ['Ctrl+Alt+R'] },
    { name: 'Record this session, or stop', keys: ['Ctrl+Alt+S'] },
  ],
  Objects: [
    { name: 'Paste', keys: ['Ctrl+V'] },
    { name: 'Select all', keys: ['Ctrl+A'] },
    { name: 'Write in it', keys: ['Enter', 'F2'] },
    { name: 'Write a calculation', keys: ['='] },
    { name: 'Write the next one, linked', keys: ['Tab'] },
    { name: 'Go to the next one, or add it', keys: ['Ctrl+Arrow'] },
    { name: 'Move by a little, by more', keys: ['Arrow', 'Shift+Arrow'] },
    { name: 'Delete', keys: ['Delete'] },
    { name: 'Give up, or choose nothing', keys: ['Escape'] },
    { name: 'Group, ungroup', keys: ['Ctrl+G', 'Ctrl+Shift+G'] },
    { name: 'Lock or unlock', keys: ['Ctrl+Shift+L'] },
    { name: 'Hide or show', keys: ['Ctrl+Shift+H'] },
    { name: 'Bring forward, to the front', keys: ['Ctrl+]', 'Ctrl+Shift+]'] },
    { name: 'Send backward, to the back', keys: ['Ctrl+[', 'Ctrl+Shift+['] },
    { name: 'Copy its look, paste it', keys: ['Ctrl+Alt+C', 'Ctrl+Alt+V'] },
    { name: 'Make a prefab', keys: ['Ctrl+Alt+K'] },
    { name: 'Move to a new page', keys: ['Ctrl+Alt+F'] },
    { name: 'Lay out in a frame', keys: ['Shift+A'] },
    { name: 'Lay out as a tree, in layers, around', keys: ['Shift+T', 'Shift+Y', 'Shift+R'] },
  ],
  'In a text': [
    { name: 'Bold, italic, underlined', keys: ['Ctrl+B', 'Ctrl+I', 'Ctrl+U'] },
    { name: 'Struck through, code', keys: ['Ctrl+Shift+X', 'Ctrl+E'] },
    { name: 'Title', keys: ['Ctrl+Alt+1'] },
    { name: 'Numbers, bullets', keys: ['Ctrl+Shift+7', 'Ctrl+Shift+8'] },
    { name: 'Checkboxes', keys: ['Ctrl+Shift+9'] },
    { name: 'A formula in the text', keys: ['Alt+='] },
    { name: 'A new line where Enter ends', keys: ['Shift+Enter'] },
  ],
  'In a small table': [
    { name: 'Next cell, the one before', keys: ['Tab', 'Shift+Tab'] },
    { name: 'Write in the cell, then go down', keys: ['Enter'] },
    { name: 'Go to another cell, choose several', keys: ['Arrow', 'Shift+Arrow'] },
    { name: 'Choose all the cells', keys: ['Ctrl+A'] },
    { name: 'Empty the cells', keys: ['Delete'] },
    { name: 'Leave the cell, then the table', keys: ['Escape'] },
  ],
  'On a database page': [
    { name: 'Table, relation', keys: ['T', 'R'] },
    { name: 'Enum, named type', keys: ['E', 'Y'] },
    { name: 'Group, text', keys: ['G', 'X'] },
    { name: 'Column: key, may be empty, unique', keys: ['K', 'N', 'U'] },
    { name: 'Column up, down', keys: ['Alt+Up', 'Alt+Down'] },
  ],
  'In the tree of pages': [
    { name: 'New page', keys: ['N'] },
    { name: 'Put under the page above, take out', keys: ['Tab', 'Shift+Tab'] },
    { name: 'Fold or unfold with what is inside', keys: ['Alt+click'] },
  ],
  'On a page of variables': [
    { name: 'A formula as text, or drawn', keys: ['Ctrl+Shift+E'] },
    { name: 'Take several lines', keys: ['Shift+Arrow'] },
  ],
};

// Where a command of the table is shown
function groupOf(command: RibbonCommand): string {
  if (command.tool !== undefined) {
    return 'Tools';
  }

  if (command.group === 'Media') {
    return 'Tools';
  }

  return command.needs === 'selection' && command.tab !== 'View'
    ? 'Objects'
    : command.group === 'History'
      ? 'Objects'
      : command.group === 'Go'
        ? 'Find and go'
        : 'View';
}

/**
 * keyed
 *
 * Args:    label: a command's, "Rectangle (R)"
 * Returns: its name and its key, undefined for a command without one
 */
function keyed(label: string): Shortcut | undefined {
  const [, name, keys] = /^(.*?) \(([^)]+)\)$/u.exec(label) ?? [];
  return name === undefined || keys === undefined ? undefined : { name, keys: [keys] };
}

/**
 * shortcutGroups
 *
 * Returns: every key of the app, in the groups of the list: the commands' own, then the others
 */
export function shortcutGroups(): ShortcutGroup[] {
  const groups = new Map<string, Shortcut[]>(
    ['Tools', ...Object.keys(OTHERS)].map((title) => [title, []]),
  );

  for (const command of [...FIXED, ...RIBBON_COMMANDS]) {
    const line = keyed(command.label);

    if (line) {
      groups.get(groupOf(command))?.push(line);
    }
  }

  // A key more for what a command has already is on its line
  for (const [title, others] of Object.entries(OTHERS)) {
    for (const one of others) {
      const lines = groups.get(title) ?? [];
      const at = lines.findIndex(({ name }) => name === one.name);
      const same = lines[at];

      if (same) {
        lines[at] = { ...same, keys: [...same.keys, ...one.keys] };
      } else {
        lines.push(one);
      }
    }
  }

  return [...groups].map(([title, lines]) => ({ title, lines }));
}
