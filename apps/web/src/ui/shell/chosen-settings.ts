// The settings of what is chosen, as Ctrl+K lists them (docs/specs/one-simple-app.md, "One table of settings"):
// those "Add a setting" finds in its panel, from the same tables.
import type { DatabaseDesk } from '../../database/editing/desk.js';
import { aboutOf, DATABASE_SETTINGS } from '../inspector/database/settings.js';
import { SELECTION_SETTINGS, type Selected } from '../inspector/settings-table.js';
import { findSettings, type Setting } from '../inspector/settings.js';

/** What is chosen on the board, and a database page's desk. */
export interface Chosen {
  of: Selected;
  desk: DatabaseDesk | undefined;
}

const found = <C>(settings: readonly Setting<C>[], of: C, typed: string): string[] =>
  findSettings(
    settings.filter((one) => one.applies(of)),
    typed,
  ).map(({ name }) => name);

/**
 * settingsFound
 *
 * Args:    chosen: undefined for nothing; typed: the words typed
 * Returns: the names of its settings they find; none without a word, or when it is locked
 */
export function settingsFound(chosen: Chosen | undefined, typed: string): string[] {
  if (!chosen || typed.trim() === '') {
    return [];
  }

  const { state } = chosen.of;

  if ('locked' in state && state.locked === true) {
    return [];
  }

  if (!chosen.desk) {
    return found(SELECTION_SETTINGS, chosen.of, typed);
  }

  const about = aboutOf(chosen.desk);
  return about ? found(DATABASE_SETTINGS, about, typed) : [];
}
