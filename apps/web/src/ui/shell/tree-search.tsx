// The tree's search, as Figma's (docs/specs/layers-and-modes.md, items 16 to 18): a field in place
// of the "Pages" title and, once something is typed, its results in place of the pages: the pages by
// title, what the page shown holds, then what the others do, twenty a group. Up and Down move
// through them, Enter or a press opens the page and shows the object selected; the results stay, so
// the next one is a press away. After Enter the keyboard stays in the field, for the same reason;
// after a press it goes to the board, as for any press of the tree. Escape or the cross gives the
// pages back. "To check" lists what may be wrong anywhere (to-check.ts). Loaded on first use (React.lazy), so the first script does not grow.
import { useEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { DEFAULT_PAGE_TITLE } from '@applied/contracts/title';
import type { Notebook } from '../../api/notebook.js';
import { searchTree, type FoundInTree, type TreeFound } from '../../api/project.js';
import type { ReplaceAsk } from '../../api/replace.js';
import {
  besideText,
  lineWith,
  Marked,
  pageLine,
  SEARCH_WAIT_MS,
  type Pick,
} from '../found-text.js';
import { loadedOnce } from '../loaded.js';
import { boardVariables } from '../../board/variables.js';
import { remarkAsks } from '../../board/remark-asks.js';
import { findRemarks, type RemarkGroup } from '../remarks/remark-rows.js';
import { askPicked } from '../inspector/database/open-line.js';
import './tree-search.css';

// Fetched with the first search, so that what is typed after its button is in its field
const replacePanel = loadedOnce(
  () => import('./replace-panel.js').then((module) => module.ReplacePanel),
  null,
  {
    into: '.replace-field',
    close: ({ onClose }) => {
      onClose();
    },
  },
);

/**
 * TreeSearchProps
 *
 * Usage:  the search's props:
 *   - notebook, page: the project's sections and pages, and the page shown
 *   - asked:    how many times the search was asked for: asked again, its words are selected
 *   - onTyped:  called with whether something is typed (the pages then make room for the results)
 *   - onPick:   a result picked; onClose: Escape or the cross
 *   - onReplace: words replaced (replace-panel.tsx), answering how many times
 *   - search:   the API's (a fake in the tests)
 */
export interface TreeSearchProps {
  notebook: Notebook;
  page: number;
  asked: number;
  onTyped: (typed: boolean) => void;
  onPick: (pick: Pick) => void;
  onClose: () => void;
  onReplace: (ask: ReplaceAsk) => Promise<number>;
  search?: (words: string, page: number, signal?: AbortSignal) => Promise<TreeFound>;
}

// What asks for all that may be wrong, or for as much of it as can be no other word
const ASKS_CHECK = /^(to )?check$|^to c(h(ec?)?)?$/iu;

// A result as listed: what it says, what lies under it, what picking it does
interface Row {
  key: string;
  label: string;
  under: string;
  pick: Pick;
}

// A group as listed: its name, its rows, whether the project holds more of them
interface Group {
  name: string;
  rows: Row[];
  more: boolean;
  /** Not said how many they are. */
  uncounted?: boolean;
}

const titled = (title: string | undefined): string =>
  title === undefined || title === '' ? DEFAULT_PAGE_TITLE : title;

// An object's row: under it its frame on the page shown, its page elsewhere
function rowOf(found: FoundInTree, words: string, under: string): Row {
  const { kind, id, x, y, width, height, column, of } = found;
  const onBoard = kind === 'arrow' || kind === 'brick';
  const line = pageLine(kind, id);
  const object = `${kind === 'arrow' ? 'a#' : onBoard ? '#' : kind}${String(id)}`;

  return {
    // A table is found by several of its texts
    key: of === undefined ? object : `${object}-${of}-${found.text}`.replace(/\s+/gu, '_'),
    label: lineWith(found.text, words),
    under: besideText(of, under),
    pick: {
      page: found.page,
      ...(onBoard ? { object, box: { x, y, width, height } } : {}),
      ...(column === undefined ? {} : { column }),
      ...(line ? { line } : {}),
    },
  };
}

/**
 * searchGroups
 *
 * Args:    found: the API's answer; words: the words it was asked; notebook: the project's pages
 * Returns: the groups to list, in their order, the empty ones left out
 */
function searchGroups(found: TreeFound, words: string, notebook: Notebook): Group[] {
  const pages = new Map(notebook.pages.map((page) => [page.id, page]));
  const folders = new Map(notebook.sections.map((section) => [section.id, section.name]));

  return [
    {
      name: 'Pages',
      more: found.pages.more,
      rows: found.pages.found.map(({ id, title }) => ({
        key: `p${String(id)}`,
        label: titled(title),
        under: folders.get(pages.get(id)?.section ?? 0) ?? '',
        pick: { page: id },
      })),
    },
    {
      name: 'On this page',
      more: found.here.more,
      rows: found.here.found.map((one) =>
        rowOf(one, words, one.frame === undefined ? '' : one.frame === '' ? 'Frame' : one.frame),
      ),
    },
    {
      name: 'On the other pages',
      more: found.elsewhere.more,
      rows: found.elsewhere.found.map((one) =>
        rowOf(one, words, titled(pages.get(one.page)?.title)),
      ),
    },
  ].filter((group) => group.rows.length > 0);
}

/**
 * TreeSearch
 *
 * Args:    see TreeSearchProps
 * Returns: the field with its cross, then the results while something is typed
 */
export function TreeSearch({
  notebook,
  page,
  asked,
  onTyped,
  onPick: picked,
  onClose,
  onReplace,
  search = searchTree,
}: TreeSearchProps): ReactElement {
  const onPick = (pick: Pick): void => {
    setReads((n) => n + 1);
    askPicked(pick);

    if (pick.remark !== undefined) {
      remarkAsks.ask({ open: pick.remark });
    }

    picked(pick);
  };
  const [words, setWords] = useState('');
  const [answer, setAnswer] = useState<
    { words: string; found: TreeFound; remarks: RemarkGroup[] } | undefined
  >(undefined);
  const [current, setCurrent] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [checks, setChecks] = useState<{ words: string; groups: Group[] } | undefined>(undefined);
  // What is to check is read again each time one comes back to the field, or goes to one of them
  const [reads, setReads] = useState(0);
  const typed = words.trim();
  const showReplace = (shown: boolean): void => {
    setReplacing(shown);
    onTyped(shown || typed !== '');
  };
  const [replacing, setReplacing] = useState(false);

  useEffect(() => {
    replacePanel.load().catch(() => undefined);
  }, []);

  // Asked for, the first time or again: the keyboard in the field, its words selected
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [asked]);

  // Searched a moment after the last key, the search before aborted; again on another page, whose
  // objects are then those of "On this page"
  useEffect(() => {
    if (typed === '') {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      Promise.all([search(typed, page, aborted.signal), findRemarks(typed)]).then(
        ([found, remarks]) => {
          if (!aborted.signal.aborted) {
            setAnswer({ words: typed, found, remarks });
          }
        },
        () => undefined,
      );
    }, SEARCH_WAIT_MS);

    return () => {
      window.clearTimeout(timer);
      aborted.abort();
    };
  }, [typed, page, search]);

  // "To check" typed (docs/specs/one-simple-app.md, item 8): what may be wrong, over what the words find
  useEffect(() => {
    if (!ASKS_CHECK.test(typed)) {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      void import('./to-check.js')
        .then(({ toCheck }) =>
          toCheck(notebook, boardVariables.all(), page, aborted.signal).then(
            ({ wrong, unsaid }) => {
              if (!aborted.signal.aborted) {
                setChecks({
                  words: typed,
                  groups: [
                    { name: 'To check', rows: wrong, more: false },
                    { name: 'Not described', rows: unsaid, more: false },
                  ].filter(({ rows: held }) => held.length > 0),
                });
              }
            },
          ),
        )
        .catch(() => undefined);
    }, SEARCH_WAIT_MS);

    return () => {
      window.clearTimeout(timer);
      aborted.abort();
    };
  }, [typed, page, notebook, reads]);

  // The answer before stays listed until the next one comes
  const groups = useMemo(
    () =>
      // While words are replaced, their places take the results' room: a remark, which is never replaced, is not there
      replacing
        ? []
        : [
            ...(checks?.words === typed ? checks.groups : []),
            ...(answer && typed !== ''
              ? [...answer.remarks, ...searchGroups(answer.found, answer.words, notebook)]
              : []),
          ],
    [answer, checks, typed, notebook, replacing],
  );
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const at = Math.min(current, rows.length - 1);

  // The current result kept in sight
  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, rows]);

  const starts = groups.map((_, n) =>
    groups.slice(0, n).reduce((sum, group) => sum + group.rows.length, 0),
  );

  return (
    <>
      <div
        className="tree-search"
        // The tree's own keys (N) and the board's are not for the field
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault();
            onClose();
          }

          if (!event.ctrlKey && !event.metaKey && !event.altKey) {
            event.stopPropagation();
          }
        }}
      >
        <div className="tree-search-field">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-3.5-3.5" />
          </svg>
          <input
            ref={input}
            type="text"
            role="combobox"
            aria-label="Search the pages and their objects"
            aria-expanded={rows.length > 0}
            aria-controls="tree-search-results"
            aria-activedescendant={rows[at] ? `found-${rows[at].key}` : undefined}
            placeholder="Search"
            autoComplete="off"
            spellCheck={false}
            value={words}
            onFocus={() => {
              setReads((n) => n + 1);
            }}
            onChange={(event) => {
              setWords(event.target.value);
              setCurrent(0);
              onTyped(replacing || event.target.value.trim() !== '');
            }}
            onKeyDown={(event) => {
              const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;

              if (step !== 0 && rows.length > 0) {
                event.preventDefault();
                setCurrent((at + step + rows.length) % rows.length);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                const row = rows[at];

                // The words just typed are not answered yet: not what the person asked
                if (row && answer?.words === typed) {
                  onPick(row.pick);
                  input.current?.focus();
                }
              }
            }}
          />
        </div>
        <button
          type="button"
          className="page-tree-action"
          aria-label="Replace words"
          title="Replace words"
          aria-pressed={replacing}
          onClick={() => {
            showReplace(!replacing);
          }}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4" />
          </svg>
        </button>
        <button
          type="button"
          className="page-tree-action"
          aria-label="Close the search"
          title="Close the search (Esc)"
          onClick={onClose}
        >
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {replacing && (
        <replacePanel.Slot
          words={typed}
          page={page}
          notebook={notebook}
          onPick={onPick}
          onClose={() => {
            showReplace(false);
            input.current?.focus();
          }}
          onReplace={onReplace}
        />
      )}
      {!replacing && typed !== '' && (
        <div
          ref={list}
          id="tree-search-results"
          role="listbox"
          aria-label="Results"
          className="tree-search-results"
        >
          {answer && rows.length === 0 && <p className="tree-search-none">Nothing found</p>}
          {groups.map((group, n) => (
            <div key={group.name} role="group" aria-label={group.name}>
              <div className="tree-search-head" aria-hidden="true">
                <span>{group.name}</span>
                {!group.uncounted && (
                  <span className="tree-search-count">
                    {group.rows.length}
                    {group.more ? '+' : ''}
                  </span>
                )}
              </div>
              {group.rows.map((row, i) => {
                const mine = (starts[n] ?? 0) + i;

                return (
                  <div
                    key={row.key}
                    id={`found-${row.key}`}
                    role="option"
                    aria-selected={mine === at}
                    className="tree-search-row"
                    onClick={() => {
                      setCurrent(mine);
                      onPick(row.pick);
                    }}
                  >
                    <span className="tree-search-label">
                      <Marked text={row.label} words={answer?.words ?? ''} />
                    </span>
                    {row.under !== '' && <span className="tree-search-under">{row.under}</span>}
                  </div>
                );
              })}
              {group.more && <p className="tree-search-more">There are more: type more letters</p>}
            </div>
          ))}
        </div>
      )}
    </>
  );
}
