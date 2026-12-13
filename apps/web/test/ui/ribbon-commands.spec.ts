// The ribbon's table (docs/specs/ribbon-unified.md): the fixed bar the same on every kind of
// page, the tools at Home's start, no command twice, three tabs and their groups; a note's Home
// (docs/specs/notes.md, item 5).
import { describe, expect, it } from 'vitest';
import {
  aboutCommands,
  commandsOf,
  FIXED,
  recentCommands,
  RIBBON_COMMANDS,
  RIBBON_TABS,
  TOOLS,
} from '../../src/ui/ribbon/commands.js';

describe('the ribbon commands', () => {
  it('keeps the fixed bar the same on every kind of page', () => {
    expect(FIXED.map((command) => command.action)).toEqual([
      'toggleLists',
      'back',
      'forward',
      'undo',
      'redo',
      'cut',
      'copy',
      'duplicate',
    ]);
    expect(FIXED.every((command) => command.tab === undefined)).toBe(true);
    expect(FIXED.every((command) => command.pages?.includes('note') === true)).toBe(true);
  });

  it("puts the tools at Home's start, in their order", () => {
    expect(TOOLS.map((command) => command.tool)).toEqual([
      'select',
      'hand',
      'rectangle',
      'ellipse',
      'diamond',
      'table',
      'relation',
      'enum',
      'view',
      'sequence',
      'routine',
      'note',
      'text',
      'text',
      'arrow',
      'line',
      'frame',
      'pencil',
      'eraser',
    ]);
    expect(TOOLS.every((command) => command.tab === 'Home')).toBe(true);
  });

  it("gives a Database page's Home its tools, Arrange and Problems last", () => {
    // docs/specs/database-editor.md, item 18
    const home = commandsOf('Home', 'database').flat();
    const labels = home.map((command) => command.label);

    // docs/specs/database-routines.md, item 19: Sequence and Function after Enum and View
    expect(labels.slice(0, 9)).toEqual([
      'Select (V)',
      'Hand (H)',
      'Table (T)',
      'Relation (R)',
      'Enum (E)',
      'View (W)',
      'Sequence (S)',
      'Function (U)',
      'Group (G)',
    ]);
    expect(labels).toContain('Arrange every table (Shift+A)');
    expect(labels.some((label) => label.startsWith('Dialect'))).toBe(false);
    expect(labels).not.toContain('Eraser');
    expect(home.at(-1)?.action).toBe('db:problems');
  });

  it('shows no command twice, by its id or by its action', () => {
    const all = [...FIXED, ...RIBBON_COMMANDS];
    const actions = all.flatMap((command) => (command.action ? [command.action] : []));

    expect(new Set(all.map((command) => command.id)).size).toBe(all.length);
    expect(new Set(actions).size).toBe(actions.length);
  });

  it("gives every tab its groups, in the spec's order: three tabs, Draw and Insert in Home", () => {
    expect(RIBBON_TABS).toEqual(['File', 'Home', 'View']);

    const groups = Object.fromEntries(
      RIBBON_TABS.map((tab) => [tab, commandsOf(tab).map((group) => group[0]?.group)]),
    );

    expect(groups).toEqual({
      File: ['Project', 'Agents'],
      Home: [
        'Move',
        'Shapes',
        'Links',
        'Draw',
        'Media',
        'Colour',
        'Text',
        'Pens',
        'Highlighters',
        'Width',
      ],
      View: ['Zoom', 'Fit', 'Focus'],
    });
  });

  it("gives a note's Home its ink's tools, its line kinds, marks and blocks, none of the board's", () => {
    const groups = Object.fromEntries(
      RIBBON_TABS.map((tab) => [tab, commandsOf(tab, 'note').map((group) => group[0]?.group)]),
    );
    expect(groups).toEqual({
      File: ['Project', 'Agents'],
      Home: [
        'Move',
        'Draw',
        // Shown while the Pencil is on, in place of the text's groups
        'Pens',
        'Highlighters',
        'Width',
        'Kinds',
        'Lists',
        'Marks',
        'Blocks',
        'Pages',
        'More',
      ],
      View: ['Focus'],
    });
    expect(
      commandsOf('Home', 'note')
        .flat()
        .filter((command) => command.tool !== undefined)
        .map((command) => command.tool),
    ).toEqual(['select', 'pencil', 'eraser']);
    expect(
      commandsOf('Home', 'note')
        .flat()
        .every(
          (command) =>
            command.tool !== undefined ||
            command.action?.startsWith('note:') === true ||
            /^(pen|highlighter|width):/.test(command.action ?? ''),
        ),
    ).toBe(true);
    expect(
      commandsOf('Home')
        .flat()
        .some((command) => command.action?.startsWith('note:')),
    ).toBe(false);
  });

  it("says the app's version in File's About, and offers the update once downloaded", () => {
    const checking = aboutCommands('0.2.0', { state: 'checking' });
    expect(checking.map((command) => [command.text, command.action])).toEqual([
      ['Version 0.2.0', 'checkUpdates'],
    ]);
    expect(checking[0]?.label).toBe('Applied 0.2.0: Checking for updates…');

    const ready = aboutCommands('0.2.0', { state: 'ready', version: '0.2.1', notes: '- Faster' });
    expect(ready.map((command) => [command.text, command.action])).toEqual([
      ['Version 0.2.0', 'checkUpdates'],
      ['Restart to update to 0.2.1', 'installUpdate'],
    ]);
  });

  it("offers File's three last projects", () => {
    const recent = recentCommands(
      ['a', 'b', 'c', 'd'].map((name) => ({ path: `C:/${name}.applied`, name })),
    );

    expect(recent.map((command) => [command.text, command.path])).toEqual([
      ['a', 'C:/a.applied'],
      ['b', 'C:/b.applied'],
      ['c', 'C:/c.applied'],
    ]);
  });
});
