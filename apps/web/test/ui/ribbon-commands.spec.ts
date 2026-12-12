// The ribbon's table (docs/specs/ribbon-tools.md, acceptance criterion 1): every tool in the
// tool bar and none in a tab, no command twice, each tab its own groups; a note's own tool bar
// and tabs (docs/specs/notes.md, item 5).
import { describe, expect, it } from 'vitest';
import {
  aboutCommands,
  commandsOf,
  NOTE_TOOLS,
  recentCommands,
  RIBBON_COMMANDS,
  RIBBON_TABS,
  tabsOf,
  TOOLS,
} from '../../src/ui/ribbon/commands.js';

describe('the ribbon commands', () => {
  it('keeps the tools in the tool bar, none in a tab', () => {
    expect(TOOLS.map((command) => command.tool)).toEqual([
      'select',
      'hand',
      'pencil',
      'rectangle',
      'ellipse',
      'diamond',
      'note',
      'text',
      'arrow',
      'line',
      'frame',
    ]);
    expect(RIBBON_COMMANDS.filter((command) => command.tool !== undefined)).toEqual([]);
  });

  it('shows no command twice, by its id or by its action', () => {
    const all = [...TOOLS, ...RIBBON_COMMANDS];

    expect(new Set(all.map((command) => command.id)).size).toBe(all.length);
    expect(new Set(RIBBON_COMMANDS.map((command) => command.action)).size).toBe(
      RIBBON_COMMANDS.length,
    );
  });

  it("gives every tab its groups, in the spec's order", () => {
    const groups = Object.fromEntries(
      RIBBON_TABS.map((tab) => [tab, commandsOf(tab).map((group) => group[0]?.group)]),
    );

    expect(groups).toEqual({
      File: ['Project'],
      Home: ['History', 'Clipboard', 'Colour', 'Text'],
      Insert: ['Media', 'Pages'],
      Draw: ['Pens', 'Highlighters', 'Width'],
      View: ['Zoom', 'Fit', 'Show', 'Focus'],
    });
  });

  it("gives a note its own tool bar and tabs, without Draw nor the board's commands", () => {
    expect(tabsOf('note')).toEqual(['File', 'Home', 'Insert', 'View']);
    expect(tabsOf('whiteboard')).toEqual(RIBBON_TABS);
    expect(NOTE_TOOLS.map((command) => command.action)).toEqual([
      'note:line:paragraph',
      'note:line:h1',
      'note:line:h2',
      'note:line:h3',
      'note:line:bullet',
      'note:line:numbered',
      'note:line:task',
    ]);

    const groups = Object.fromEntries(
      tabsOf('note').map((tab) => [tab, commandsOf(tab, 'note').map((group) => group[0]?.group)]),
    );
    expect(groups).toEqual({
      File: ['Project'],
      Home: ['History', 'Clipboard', 'Marks'],
      Insert: ['Blocks', 'Pages', 'More'],
      View: ['Show', 'Focus'],
    });
    // Every note's command runs in its editor, none of the board's shows on a note
    expect(
      commandsOf('Home', 'note')
        .flat()
        .every((command) => command.action?.startsWith('note:')),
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
