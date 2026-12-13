// Ctrl+K's matching and grouping (docs/specs/whiteboard-shell.md, item 8): what the palette lists
// for the words typed, in its groups: Pages (their titles, matched here at once), On this page and
// On other pages (the texts on boards, as the API's search finds them), then Commands (the list
// the shell gives, matched here). Accents and case are ignored (board.fold.ts); a title or a
// command ranks by how well it matches: from its start, from a word's start, anywhere, its words
// in any order, then its letters in order. Pure and kept apart from the palette's component, so it
// is unit tested without a page and may be imported without loading the palette.
import type { ReactElement } from 'react';
import { foldText, foundIn } from '@applied/contracts/fold';
import type { Notebook } from '../../api/notebook.js';
import type { Found } from '../../api/project.js';
import type { Pick } from '../search-box.js';

/**
 * PaletteCommand
 *
 * Usage:  a command as Ctrl+K lists it, the same object the dock, the bars and the menus show: its
 * id, its name, its key ("Shift+1"), its icon, what it does, and whether it can run now (false:
 * listed greyed, not run).
 */
export interface PaletteCommand {
  id: string;
  label: string;
  keys?: string;
  icon?: ReactElement;
  run: () => void;
  enabled?: boolean;
}

/**
 * matchRank
 *
 * Args:    label: a title or a command's name; query: the words typed
 * Returns: how well the label matches, lower the better: 0 from its start, 1 from a word's start,
 *          2 anywhere, 3 every word typed in it in any order, 4 the letters typed in order;
 *          undefined when it does not match, or nothing is typed
 */
export function matchRank(label: string, query: string): number | undefined {
  const words = foldText(query).trim().replace(/\s+/g, ' ');

  if (words === '') {
    return undefined;
  }

  const text = foldText(label);
  const at = text.indexOf(words);

  if (at === 0) {
    return 0;
  }

  if (at > 0) {
    return /[\s\-_/.(]/.test(text[at - 1] ?? '') ? 1 : 2;
  }

  const parts = words.split(' ');

  if (parts.length > 1 && parts.every((part) => text.includes(part))) {
    return 3;
  }

  // The letters typed in order, the spaces aside: "ztf" finds "Zoom to fit"
  let from = 0;

  for (const letter of words.replace(/ /g, '')) {
    const found = text.indexOf(letter, from);

    if (found < 0) {
      return undefined;
    }

    from = found + 1;
  }

  return 4;
}

// The entries that match, best first, those of a rank in their given order
function ranked<T>(entries: readonly T[], label: (entry: T) => string, query: string): T[] {
  return entries
    .map((entry, index) => ({ entry, index, rank: matchRank(label(entry), query) }))
    .filter((match): match is { entry: T; index: number; rank: number } => match.rank !== undefined)
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((match) => match.entry);
}

/**
 * paletteCommandsMatch
 *
 * Args:    query: the words typed; commands: every command, in the order the shell lists them
 * Returns: the commands to list: all of them, in order, while nothing is typed; else those whose
 *          name matches, best first
 */
export function paletteCommandsMatch(
  query: string,
  commands: readonly PaletteCommand[],
): PaletteCommand[] {
  return query.trim() === '' ? [...commands] : ranked(commands, (command) => command.label, query);
}

/**
 * PalettePage
 *
 * Usage:  a page as the Pages group lists it: its id, title, folder's name and kind (its icon).
 */
export interface PalettePage {
  id: number;
  title: string;
  folder: string;
  kind: string;
}

/** How many pages, and texts of each group, the palette lists at most. */
export const PALETTE_LIMIT = 8;

/**
 * palettePagesMatch
 *
 * Args:    query: the words typed; notebook: the project's sections and pages
 * Returns: the pages whose title matches, best first, at most PALETTE_LIMIT; none while nothing
 *          is typed
 */
export function palettePagesMatch(query: string, notebook: Notebook): PalettePage[] {
  if (query.trim() === '') {
    return [];
  }

  const folders = new Map(notebook.sections.map((section) => [section.id, section.name]));

  return ranked(notebook.pages, (page) => page.title, query)
    .slice(0, PALETTE_LIMIT)
    .map((page) => ({
      id: page.id,
      title: page.title,
      folder: folders.get(page.section) ?? '',
      kind: page.kind === 'diagram' ? (page.diagram ?? 'whiteboard') : page.kind,
    }));
}

/**
 * PaletteText
 *
 * Usage:  a text found on a board: its key, the line that holds the words, what it says beside it
 * (the page's title, or a table's kind and type), and what picking it does (SearchBox's Pick).
 */
export interface PaletteText {
  key: string;
  label: string;
  detail: string;
  pick: Pick;
}

// The line of a text that holds the words, else its first
function lineWith(text: string, words: string): string {
  const lines = text.split('\n');
  return lines.find((line) => foundIn(line, words) !== undefined) ?? lines[0] ?? '';
}

/**
 * paletteTexts
 *
 * Args:    found: the API's answer; words: the words searched; page: the page shown, if any;
 *          pageTitle: a page's title by id
 * Returns: the texts found, as SearchBox lists them (the bricks', then the notes' lines), parted
 *          into those of the page shown and those of other pages, at most PALETTE_LIMIT each
 */
export function paletteTexts(
  found: Found,
  words: string,
  page: number | undefined,
  pageTitle: (id: number) => string,
): { here: PaletteText[]; elsewhere: PaletteText[] } {
  const texts: (PaletteText & { page: number })[] = [
    ...found.bricks.map((brick) => ({
      // A table's several names found are several results: the key tells them apart
      key: `b${String(brick.id)}${brick.kind === undefined ? '' : `-${brick.kind}-${String(brick.column ?? brick.value ?? '')}`}`,
      label: brick.label ?? lineWith(brick.text, words),
      detail: [brick.kind, brick.type, brick.page === page ? undefined : pageTitle(brick.page)]
        .filter((part) => part !== undefined && part !== '')
        .join(' · '),
      page: brick.page,
      pick: {
        page: brick.page,
        brick: brick.id,
        box: { x: brick.x, y: brick.y, width: brick.width, height: brick.height },
        ...(brick.column === undefined ? {} : { column: brick.column }),
      },
    })),
    // A note's line that holds the words (docs/specs/notes.md, item 7)
    ...(found.notes ?? []).map((line) => ({
      key: `n${String(line.page)}-${String(line.line)}`,
      label: line.text,
      detail: line.page === page ? '' : pageTitle(line.page),
      page: line.page,
      pick: { page: line.page, words: words.trim() },
    })),
  ];
  // A text as listed, its page kept in its pick
  const strip = (text: PaletteText & { page: number }): PaletteText => ({
    key: text.key,
    label: text.label,
    detail: text.detail,
    pick: text.pick,
  });

  return {
    here: texts
      .filter((text) => text.page === page)
      .slice(0, PALETTE_LIMIT)
      .map(strip),
    elsewhere: texts
      .filter((text) => text.page !== page)
      .slice(0, PALETTE_LIMIT)
      .map(strip),
  };
}

/**
 * PaletteItem
 *
 * Usage:  one entry of the list, of one of the four kinds, with its group's name.
 */
export type PaletteItem =
  | { kind: 'page'; group: 'Pages'; key: string; page: PalettePage }
  | { kind: 'text'; group: 'On this page' | 'On other pages'; key: string; text: PaletteText }
  | { kind: 'command'; group: 'Commands'; key: string; command: PaletteCommand };

/**
 * PaletteGroup
 *
 * Usage:  a group as listed: its name and its entries, never empty.
 */
export interface PaletteGroup {
  name: PaletteItem['group'];
  items: PaletteItem[];
}

/**
 * paletteGroups
 *
 * Args:    pages, texts, commands: what matched
 * Returns: the groups in the spec's order (Pages, On this page, On other pages, Commands), the
 *          empty ones left out
 */
export function paletteGroups(
  pages: readonly PalettePage[],
  texts: { here: readonly PaletteText[]; elsewhere: readonly PaletteText[] },
  commands: readonly PaletteCommand[],
): PaletteGroup[] {
  const groups: PaletteGroup[] = [
    {
      name: 'Pages',
      items: pages.map((page) => ({
        kind: 'page',
        group: 'Pages',
        key: `p${String(page.id)}`,
        page,
      })),
    },
    {
      name: 'On this page',
      items: texts.here.map((text) => ({
        kind: 'text',
        group: 'On this page',
        key: `t${text.key}`,
        text,
      })),
    },
    {
      name: 'On other pages',
      items: texts.elsewhere.map((text) => ({
        kind: 'text',
        group: 'On other pages',
        key: `t${text.key}`,
        text,
      })),
    },
    {
      name: 'Commands',
      items: commands.map((command) => ({
        kind: 'command',
        group: 'Commands',
        key: `c${command.id}`,
        command,
      })),
    },
  ];

  return groups.filter((group) => group.items.length > 0);
}

/**
 * runnable
 *
 * Args:    item: an entry of the list
 * Returns: whether Enter or a click does something with it (a command greyed does nothing)
 */
export const runnable = (item: PaletteItem): boolean =>
  item.kind !== 'command' || item.command.enabled !== false;

/**
 * nextRunnable
 *
 * Args:    items: the list, flattened; from: the entry current; step: 1 down, -1 up
 * Returns: the next entry that can run in that direction, from staying put at either end;
 *          -1 when none can
 */
export function nextRunnable(items: readonly PaletteItem[], from: number, step: 1 | -1): number {
  for (let at = from + step; at >= 0 && at < items.length; at += step) {
    const item = items[at];

    if (item && runnable(item)) {
      return at;
    }
  }

  const current = items[from];
  return current && runnable(current) ? from : items.findIndex(runnable);
}
