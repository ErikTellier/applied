// The search (docs/specs/notebook.md, use case 8): a box in the middle of the title bar that finds
// pages by title and bricks by text in the whole project. The results show under it as the user
// types (a search a key, the one before aborted); the arrows move through them, Enter or a click
// picks one, Escape closes them. A page picked opens; a brick picked opens its page and the view
// flies to it.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { searchProject, type Found } from '../api/project.js';
import { SearchIcon } from './icons.js';

/** How long the box waits after a key before it searches, in ms. */
export const SEARCH_WAIT_MS = 120;

/**
 * Pick
 *
 * Usage:  a result picked: the page to open, and the box of the brick to fly to, if one.
 */
export interface Pick {
  page: number;
  box?: { x: number; y: number; width: number; height: number };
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
 *          picked; search: the API's search (a fake in the tests)
 * Returns: the box and, while there are words, its results
 */
export function SearchBox({
  pageTitle,
  onPick,
  search = searchProject,
}: {
  pageTitle: (id: number) => string;
  onPick: (pick: Pick) => void;
  search?: (words: string, signal?: AbortSignal) => Promise<Found>;
}): ReactElement {
  const [words, setWords] = useState('');
  const [found, setFound] = useState<Found | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    // No words, nothing searched: the results are hidden, and the box's change cleared them
    if (words.trim() === '') {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      search(words, aborted.signal).then(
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
  }, [words, search]);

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
          key: `b${String(brick.id)}`,
          label: brick.text.split('\n')[0] ?? '',
          detail: pageTitle(brick.page),
          pick: {
            page: brick.page,
            box: { x: brick.x, y: brick.y, width: brick.width, height: brick.height },
          },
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
        type="search"
        aria-label="Search"
        placeholder="Search"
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
              <span className="search-label">{row.label}</span>
              <span className="search-detail">{row.detail}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
