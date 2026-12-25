// The whiteboard's commands (docs/specs/ribbon-unified.md, whiteboard-shell.md, item 8): the fixed
// ones, the tools at Home's start, no command twice, three tabs and their groups.
import { describe, expect, it } from 'vitest';
import {
  aboutCommands,
  commandsOf,
  FIXED,
  recentCommands,
  RIBBON_COMMANDS,
  RIBBON_TABS,
  TOOLS,
} from '../../src/ui/shell/commands.js';

describe('the shell commands', () => {
  it('lists the fixed commands first, in their order', () => {
    expect(FIXED.map((command) => command.action)).toEqual([
      'toggleLists',
      'togglePanel',
      'play',
      'back',
      'forward',
      'undo',
      'redo',
      'cut',
      'copy',
      'duplicate',
      'tidy',
    ]);
    expect(FIXED.every((command) => command.tab === undefined)).toBe(true);
  });

  it("puts the tools at Home's start, in their order", () => {
    expect(TOOLS.map((command) => command.tool)).toEqual([
      'select',
      'hand',
      'rectangle',
      'ellipse',
      'diamond',
      'note',
      'text',
      'arrow',
      'line',
      'frame',
      'pencil',
      'remark',
      'eraser',
    ]);
    expect(TOOLS.every((command) => command.tab === 'Home')).toBe(true);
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
