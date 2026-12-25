// The command palette with every command of a whiteboard (docs/specs/whiteboard-shell.md, item 8): the
// tools and the actions of the table the ribbon was drawn from, and the project's. The table is
// only the palette's, so it is fetched with it, outside a whiteboard's first script.
import type { ReactElement } from 'react';
import { askSetting } from '../inspector/ask-setting.js';
import { settingsFound, type Chosen } from './chosen-settings.js';
import { CommandPalette, type CommandPaletteProps } from './command-palette.js';
import { FIXED, recentCommands, RIBBON_COMMANDS, type RibbonCommand } from './commands.js';

/**
 * CommandListProps
 *
 * Usage:  the palette's props but its commands, and what these need: the desktop app's recent
 * projects (none in a browser), whether the project is the desktop app's, whether something is
 * selected, what a command picked does, what is chosen and how its panel opens.
 */
export interface CommandListProps extends Omit<CommandPaletteProps, 'commands' | 'settings'> {
  recent: readonly { path: string; name: string }[];
  desktop: boolean;
  selected: boolean;
  onCommand: (command: RibbonCommand) => void;
  chosen: Chosen | undefined;
  onSettings: () => void;
}

/**
 * CommandList
 *
 * Args:    see CommandListProps
 * Returns: the palette, its commands those the project and the selection allow
 */
export function CommandList({
  recent,
  desktop,
  selected,
  onCommand,
  chosen,
  onSettings,
  ...palette
}: CommandListProps): ReactElement {
  const commands = [...FIXED, ...RIBBON_COMMANDS, ...recentCommands(recent)]
    .filter((one) => one.needs !== 'desktop' || desktop)
    .map((one) => {
      const named = /^(.*?) \(([^)]+)\)$/u.exec(one.label);

      return {
        id: one.id,
        label: named?.[1] ?? one.label,
        ...(named?.[2] === undefined ? {} : { keys: named[2] }),
        enabled: one.needs !== 'selection' || selected,
        run: () => {
          onCommand(one);
        },
      };
    });

  return (
    <CommandPalette
      {...palette}
      commands={commands}
      settings={(words) =>
        settingsFound(chosen, words).map((name) => ({
          id: name,
          label: name,
          run: () => {
            askSetting(name);
            onSettings();
          },
        }))
      }
    />
  );
}
