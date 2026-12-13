// Ctrl+K (docs/specs/whiteboard-shell.md, item 8): one field at the window's top, over a dimmed
// page, that finds a page by its title, a text on a board (the API's search, as the search box
// did) and a command of the dock, the bars and the menus. Its results show in groups as the user
// types (the texts a moment after a key, the search before aborted); the arrows move through them,
// Enter or a click runs a command or opens what was found, Escape or a press on the veil closes
// it. Its caller gives the keyboard back to the board on close. Loaded on first use (React.lazy),
// so the first script does not grow; its matching lives in palette-match.ts.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { foundIn } from '@applied/contracts/fold';
import type { Notebook } from '../../api/notebook.js';
import { searchProject, type Found } from '../../api/project.js';
import { PageTypeIcon } from '../page-type-icons.js';
import { SEARCH_WAIT_MS, type Pick } from '../search-box.js';
import {
  nextRunnable,
  paletteCommandsMatch,
  paletteGroups,
  palettePagesMatch,
  paletteTexts,
  runnable,
  type PaletteCommand,
  type PaletteItem,
} from './palette-match.js';
import { CommandIcon, FindIcon, TextFoundIcon } from './panel-icons.js';
import './command-palette.css';

export { paletteCommandsMatch, type PaletteCommand } from './palette-match.js';

/**
 * CommandPaletteProps
 *
 * Usage:  the palette's props:
 *   - notebook: the project's sections and pages (the Pages group); page: the page shown, whose
 *               texts are "On this page"
 *   - commands: every command, as data, in the order to list them while nothing is typed
 *   - pageTitle: a page's title by id (a text found names its page)
 *   - onOpenPage: a page picked; onPick: a text picked (SearchBox's Pick, for
 *               engine.notebook.find); a command picked runs itself
 *   - onClose: Escape, the veil pressed, or after any pick (before it runs): the caller hides the
 *               palette and gives the keyboard back to the board
 *   - search: the API's search (a fake in the tests); initial: the words it opens with
 */
export interface CommandPaletteProps {
  notebook: Notebook;
  page?: number | undefined;
  commands: readonly PaletteCommand[];
  pageTitle: (id: number) => string;
  onOpenPage: (id: number) => void;
  onPick: (pick: Pick) => void;
  onClose: () => void;
  search?: (words: string, signal?: AbortSignal, page?: number) => Promise<Found>;
  initial?: string;
}

// A label, the words it matched marked
function Marked({ text, words }: { text: string; words: string }): ReactElement {
  const at = foundIn(text, words);

  if (!at) {
    return <>{text}</>;
  }

  return (
    <>
      {text.slice(0, at[0])}
      <mark className="palette-mark">{text.slice(at[0], at[1])}</mark>
      {text.slice(at[1])}
    </>
  );
}

/**
 * CommandPalette
 *
 * Args:    see CommandPaletteProps
 * Returns: the veil and the dialog named "Command palette": its field and its groups of results
 */
export function CommandPalette({
  notebook,
  page,
  commands,
  pageTitle,
  onOpenPage,
  onPick,
  onClose,
  search = searchProject,
  initial = '',
}: CommandPaletteProps): ReactElement {
  const [words, setWords] = useState(initial);
  const [found, setFound] = useState<{ words: string; found: Found } | undefined>(undefined);
  const [current, setCurrent] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const typed = words.trim();

  // Opened: the keyboard in the field, its words selected
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  // The texts on the boards, searched a moment after the last key, the search before aborted
  useEffect(() => {
    if (typed === '') {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      search(typed, aborted.signal, page).then(
        (answer) => {
          setFound({ words: typed, found: answer });
        },
        () => undefined,
      );
    }, SEARCH_WAIT_MS);

    return () => {
      window.clearTimeout(timer);
      aborted.abort();
    };
  }, [typed, search, page]);

  const groups = useMemo(() => {
    const texts =
      found && typed !== '' && found.words === typed
        ? paletteTexts(found.found, typed, page, pageTitle)
        : { here: [], elsewhere: [] };

    return paletteGroups(
      palettePagesMatch(typed, notebook),
      texts,
      paletteCommandsMatch(typed, commands),
    );
  }, [found, typed, page, pageTitle, notebook, commands]);
  const items = useMemo(() => groups.flatMap((group) => group.items), [groups]);
  // The current entry, kept on one that can run as the list changes
  const at = items[current] && runnable(items[current]) ? current : nextRunnable(items, -1, 1);

  // The current entry kept in sight
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at]);

  const choose = (item: PaletteItem | undefined): void => {
    if (!item || !runnable(item)) {
      return;
    }

    onClose();

    if (item.kind === 'command') {
      item.command.run();
    } else if (item.kind === 'page') {
      onOpenPage(item.page.id);
    } else {
      onPick(item.text.pick);
    }
  };

  // Each group's first entry's place in the flattened list
  const starts = groups.map((_, n) =>
    groups.slice(0, n).reduce((sum, group) => sum + group.items.length, 0),
  );

  return (
    <>
      <div className="palette-veil" aria-hidden="true" onPointerDown={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        className="palette"
        // The board's keys stay out while the palette has the keyboard
        onKeyDown={(event) => {
          event.stopPropagation();
        }}
      >
        <div className="palette-field">
          <FindIcon />
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Search pages, texts and commands"
            aria-expanded={items.length > 0}
            aria-controls="palette-results"
            aria-activedescendant={items[at] ? `palette-${items[at].key}` : undefined}
            placeholder="Find a page, a text or a command"
            autoComplete="off"
            spellCheck={false}
            value={words}
            onChange={(event) => {
              setWords(event.target.value);
              setCurrent(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setCurrent(nextRunnable(items, at, 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setCurrent(nextRunnable(items, at, -1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                choose(items[at]);
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onClose();
              }
            }}
          />
          <kbd className="palette-esc">Esc</kbd>
        </div>
        <div
          ref={list}
          id="palette-results"
          role="listbox"
          aria-label="Results"
          className="palette-results"
        >
          {groups.length === 0 && <p className="palette-none">Nothing found</p>}
          {groups.map((group, n) => (
            <div key={group.name} role="group" aria-label={group.name}>
              <div className="palette-head" aria-hidden="true">
                {group.name}
              </div>
              {group.items.map((item, i) => {
                const mine = (starts[n] ?? 0) + i;
                const off = !runnable(item);

                return (
                  <div
                    key={item.key}
                    id={`palette-${item.key}`}
                    role="option"
                    aria-selected={mine === at}
                    aria-disabled={off ? true : undefined}
                    className={mine === at ? 'palette-row palette-row-current' : 'palette-row'}
                    onPointerDown={(event) => {
                      event.preventDefault();
                    }}
                    onPointerMove={() => {
                      if (!off && mine !== at) {
                        setCurrent(mine);
                      }
                    }}
                    onClick={() => {
                      choose(item);
                    }}
                  >
                    <span className="palette-icon">
                      {item.kind === 'page' ? (
                        <PageTypeIcon id={item.page.kind} size={15} />
                      ) : item.kind === 'text' ? (
                        <TextFoundIcon />
                      ) : (
                        (item.command.icon ?? <CommandIcon />)
                      )}
                    </span>
                    <span className="palette-label">
                      {item.kind === 'page' ? (
                        <Marked text={item.page.title} words={typed} />
                      ) : item.kind === 'text' ? (
                        <Marked text={item.text.label} words={typed} />
                      ) : (
                        <Marked text={item.command.label} words={typed} />
                      )}
                    </span>
                    <span className="palette-hint">
                      {item.kind === 'page'
                        ? item.page.folder
                        : item.kind === 'text'
                          ? item.text.detail
                          : (item.command.keys ?? '')}
                    </span>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
