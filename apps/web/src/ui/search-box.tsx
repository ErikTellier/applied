// The search (docs/specs/notebook.md, use case 8; docs/specs/selection-tab.md, revision 3, item 5):
// a button in the title row, its box and results dropped under it while it is open, that finds
// pages by title and bricks by text in the whole project. The results show under it as the user
// types (a search a key, the one before aborted); the arrows move through them, Enter or a click
// picks one, Escape closes them. A page picked opens; a brick picked opens its page, the view
// flies to it and it is selected. Ctrl+F (⌘F) opens it from anywhere; Escape, a click outside or
// a pick closes it. Accents and case
// are ignored (board.fold.ts); each result shows the words it matched, marked, a brick by the
// line of its text that holds them.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { foundIn } from '@applied/contracts/fold';
import { searchProject, type Found } from '../api/project.js';
import { SearchIcon } from './icons.js';

/** The attribute of the button that opens and closes the search: a press on it is not outside. */
const SEARCH_TOGGLE = 'data-search-toggle';

/**
 * SearchButton
 *
 * Args:    pageTitle, onPick: as SearchBox's
 * Returns: the title row's search (docs/specs/selection-tab.md, revision 3, item 5): a magnifier
 *          and its shortcut; pressed, or Ctrl+F, the box drops under it, the keyboard in it; a
 *          pick, Escape or a press outside closes it
 */
export function SearchButton({
  pageTitle,
  onPick,
  page,
}: {
  pageTitle: (id: number) => string;
  onPick: (pick: Pick) => void;
  /** The page open, whose results the search ranks first. */
  page?: number;
}): ReactElement {
  const [open, setOpen] = useState(false);

  // Ctrl+F (⌘F on a Mac) opens it rather than the browser's find; the box, once shown, selects
  // its words on the next
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  const close = (): void => {
    setOpen(false);
  };

  return (
    <div className="search-button-host">
      <button
        type="button"
        className="title-bar-button search-button"
        {...{ [SEARCH_TOGGLE]: '' }}
        aria-label="Search (Ctrl+F)"
        title="Search (Ctrl+F)"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        <SearchIcon />
        <span className="search-button-keys">Ctrl+F</span>
      </button>
      {open && (
        <div className="search-pop">
          <SearchBox
            pageTitle={pageTitle}
            {...(page === undefined ? {} : { page })}
            autoFocus
            onDismiss={close}
            onPick={(pick) => {
              close();
              onPick(pick);
            }}
          />
        </div>
      )}
    </div>
  );
}

/** How long the box waits after a key before it searches, in ms. */
export const SEARCH_WAIT_MS = 120;

/**
 * Pick
 *
 * Usage:  a result picked: the page to open, the brick to fly to and select, if one (its id and
 * its box), or in a note the words to select.
 */
export interface Pick {
  page: number;
  brick?: number;
  box?: { x: number; y: number; width: number; height: number };
  /** A note's result: the words to select in its text. */
  words?: string;
  /** A Database page's column found by its name: its id, to open in the side panel. */
  column?: number;
}

// The line of a text that holds the words, else its first
function lineWith(text: string, words: string): string {
  const lines = text.split('\n');
  return lines.find((line) => foundIn(line, words) !== undefined) ?? lines[0] ?? '';
}

// A result's label, the words it matched marked
function Marked({ text, words }: { text: string; words: string }): ReactElement {
  const at = foundIn(text, words);

  if (!at) {
    return <>{text}</>;
  }

  return (
    <>
      {text.slice(0, at[0])}
      <mark className="search-mark">{text.slice(at[0], at[1])}</mark>
      {text.slice(at[1])}
    </>
  );
}

// A result as listed: what it shows and what picking it does
interface Row {
  key: string;
  label: string;
  detail: string;
  pick: Pick;
}

/**
 * SearchBox
 *
 * Args:    pageTitle: a page's title by id (a brick's result names its page); onPick: a result
 *          picked; search: the API's search (a fake in the tests); autoFocus: whether it takes
 *          the keyboard when shown; onDismiss: Escape or a press outside it, its button aside
 * Returns: the box and, while there are words, its results
 */
export function SearchBox({
  pageTitle,
  onPick,
  search = searchProject,
  autoFocus = false,
  onDismiss,
  page,
}: {
  pageTitle: (id: number) => string;
  onPick: (pick: Pick) => void;
  search?: (words: string, signal?: AbortSignal, page?: number) => Promise<Found>;
  page?: number;
  autoFocus?: boolean;
  onDismiss?: () => void;
}): ReactElement {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  // Ctrl+F (⌘F on a Mac) goes to the box, its words selected, rather than the browser's find
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener('keydown', onKey, true);

    return () => {
      window.removeEventListener('keydown', onKey, true);
    };
  }, []);

  // Shown from its button or Ctrl+F: the keyboard in its field
  useEffect(() => {
    if (autoFocus) {
      input.current?.focus();
    }
  }, [autoFocus]);

  // Dismissed by a press outside it (its button aside: the button closes it itself)
  useEffect(() => {
    if (!onDismiss) {
      return undefined;
    }

    const onDown = (event: PointerEvent): void => {
      const target = event.target;

      if (
        target instanceof Element &&
        !box.current?.contains(target) &&
        target.closest(`[${SEARCH_TOGGLE}]`) === null
      ) {
        onDismiss();
      }
    };
    window.addEventListener('pointerdown', onDown, true);

    return () => {
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [onDismiss]);

  useEffect(() => {
    // No words, nothing searched: the results are hidden, and the box's change cleared them
    if (words.trim() === '') {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      search(words, aborted.signal, page).then(
        (answer) => {
          setFound(answer);
          setCurrent(0);
        },
        () => undefined,
      );
    }, SEARCH_WAIT_MS);

    return () => {
      window.clearTimeout(timer);
      aborted.abort();
    };
  }, [words, search, page]);

  // A click outside closes the results
  useEffect(() => {
    if (!open) {
      return undefined;
    }

    const onDown = (event: PointerEvent): void => {
      if (!box.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onDown, true);

    return () => {
      window.removeEventListener('pointerdown', onDown, true);
    };
  }, [open]);

  const rows: Row[] = found
    ? [
        ...found.pages.map((page) => ({
          key: `p${String(page.id)}`,
          label: page.title,
          detail: 'Page',
          pick: { page: page.id },
        })),
        ...found.bricks.map((brick) => ({
          // A table's several names found are several results: the key tells them apart
          key: `b${String(brick.id)}${brick.kind === undefined ? '' : `-${brick.kind}-${String(brick.column ?? brick.value ?? '')}`}`,
          label: brick.label ?? lineWith(brick.text, words),
          detail: [brick.kind, brick.type, pageTitle(brick.page)]
            .filter((part) => part !== undefined && part !== '')
            .join(' · '),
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
          detail: pageTitle(line.page),
          pick: { page: line.page, words: words.trim() },
        })),
      ]
    : [];

  const choose = (row: Row | undefined): void => {
    if (!row) {
      return;
    }

    setOpen(false);
    setWords('');
    onPick(row.pick);
  };

  return (
    <div ref={box} className="search-box">
      <span className="search-icon" aria-hidden="true">
        <SearchIcon />
      </span>
      <input
        ref={input}
        type="search"
        aria-label="Search"
        placeholder="Search (Ctrl+F)"
        value={words}
        aria-expanded={open && words.trim() !== ''}
        aria-controls="search-results"
        role="combobox"
        onFocus={() => {
          setOpen(true);
        }}
        onChange={(event) => {
          setWords(event.target.value);
          setOpen(true);

          if (event.target.value.trim() === '') {
            setFound(undefined);
          }
        }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault();
            setCurrent((at) => Math.min(at + 1, Math.max(rows.length - 1, 0)));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setCurrent((at) => Math.max(at - 1, 0));
          } else if (event.key === 'Enter') {
            event.preventDefault();
            choose(rows[current]);
          } else if (event.key === 'Escape') {
            setOpen(false);
            event.currentTarget.blur();
            onDismiss?.();
          }
        }}
      />
      {open && words.trim() !== '' && found && (
        <ul id="search-results" role="listbox" aria-label="Results" className="search-results">
          {rows.length === 0 && <li className="search-none">Nothing found</li>}
          {rows.map((row, index) => (
            <li
              key={row.key}
              role="option"
              aria-selected={index === current}
              className={index === current ? 'search-row search-row-current' : 'search-row'}
              onPointerDown={(event) => {
                event.preventDefault();
              }}
              onClick={() => {
                choose(row);
              }}
            >
              <span className="search-label">
                <Marked text={row.label} words={words} />
              </span>
              <span className="search-detail">{row.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
