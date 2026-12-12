// The ribbon's table (docs/specs/ribbon-tools.md, acceptance criterion 1): every tool in the
// tool bar and none in a tab, no command twice, each tab its own groups.
import { describe, expect, it } from 'vitest';
import {
  commandsOf,
  recentCommands,
  RIBBON_COMMANDS,
  RIBBON_TABS,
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
