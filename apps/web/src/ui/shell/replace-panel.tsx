// The replacement of words, under the tree's search (docs/specs/one-simple-app.md, item 31): the words to write, on this
// page or on all of them, how many places change and each of them as it will read, then the button that does it. It
// says what is left out. Loaded the first time its button is pressed.
import { useEffect, useRef, useState, type ReactElement } from 'react';
import { DEFAULT_PAGE_TITLE } from '@applied/contracts/title';
import type { Notebook } from '../../api/notebook.js';
import {
  previewReplace,
  type ReplaceAsk,
  type ReplacePlace,
  type ReplacePreview,
} from '../../api/replace.js';
import { SEARCH_WAIT_MS, type Pick } from '../found-text.js';
import './replace-panel.css';

/**
 * ReplacePanelProps
 *
 * Usage:  the panel's props:
 *   - words:         those of the search's field, looked for
 *   - page, notebook: the page shown, and the project's
 *   - onPick:        a place pressed: its page opened, the object shown
 *   - onClose:       Escape: the search's results again
 *   - onReplace:     does it; answers how many times
 *   - preview:       the API's (a fake in the tests)
 */
export interface ReplacePanelProps {
  words: string;
  page: number;
  notebook: Notebook;
  onPick: (pick: Pick) => void;
  onClose: () => void;
  onReplace: (ask: ReplaceAsk) => Promise<number>;
  preview?: (ask: ReplaceAsk, signal?: AbortSignal) => Promise<ReplacePreview>;
}

// The letters kept before the words found, in the narrow column
const LEADING = 14;

const several = (count: number, one: string, more = `${one}s`): string =>
  `${String(count)} ${count === 1 ? one : more}`;

// What stands just before the words, from a whole word on: the words themselves stay in sight
const leading = (before: string): string =>
  before.length <= LEADING
    ? before.trimStart()
    : `…${before.slice(-LEADING).replace(/^\S*\s/u, '')}`;

// The places by page, in the order the server gives them
function byPage(places: ReplacePlace[]): Map<number, ReplacePlace[]> {
  const pages = new Map<number, ReplacePlace[]>();

  for (const place of places) {
    pages.set(place.page, [...(pages.get(place.page) ?? []), place]);
  }

  return pages;
}

/**
 * ReplacePanel
 *
 * Args:    see ReplacePanelProps
 * Returns: the words to write, where, what will change, and the button
 */
export function ReplacePanel({
  words,
  page,
  notebook,
  onPick,
  onClose,
  onReplace,
  preview = previewReplace,
}: ReplacePanelProps): ReactElement {
  const [written, setWritten] = useState('');
  const [everywhere, setEverywhere] = useState(false);
  const [answer, setAnswer] = useState<{ to: string; found: ReplacePreview } | undefined>(
    undefined,
  );
  const [said, setSaid] = useState('');
  const [busy, setBusy] = useState(false);
  // Counted up once words are replaced: the places are read again
  const [reads, setReads] = useState(0);
  const field = useRef<HTMLInputElement>(null);
  // What was found for other words, or before a replacement, can no longer be pressed on
  const asking = JSON.stringify([words, written, everywhere, page, reads]);
  const found = answer?.to === asking ? answer.found : undefined;

  useEffect(() => {
    field.current?.focus();
  }, []);

  useEffect(() => {
    if (words === '') {
      return undefined;
    }

    const aborted = new AbortController();
    const timer = window.setTimeout(() => {
      const ask = { find: words, with: written, ...(everywhere ? {} : { page }) };
      preview(ask, aborted.signal).then(
        (places) => {
          if (!aborted.signal.aborted) {
            setAnswer({ to: asking, found: places });
          }
        },
        () => undefined,
      );
    }, SEARCH_WAIT_MS);

    return () => {
      window.clearTimeout(timer);
      aborted.abort();
    };
  }, [words, written, everywhere, page, preview, asking]);

  const replace = (): void => {
    if (busy || !found || found.objects === 0) {
      return;
    }

    setBusy(true);
    const pages = found.pages;
    onReplace({ find: words, with: written, ...(everywhere ? {} : { page }) })
      .then((times) => {
        setSaid(
          `Replaced ${several(times, 'time')}. ${
            everywhere && pages > 1 ? 'Ctrl+Z on each page undoes it there.' : 'Ctrl+Z undoes it.'
          }`,
        );
      })
      .catch(() => {
        setSaid('Nothing was replaced: try again.');
      })
      .finally(() => {
        setBusy(false);
        setReads((n) => n + 1);
      });
  };

  const titles = new Map(notebook.pages.map(({ id, title }) => [id, title || DEFAULT_PAGE_TITLE]));
  const listed = found ? byPage(found.places) : new Map<number, ReplacePlace[]>();
  const kept = found
    ? [
        ...(found.locked > 0 ? [`${String(found.locked)} locked`] : []),
        ...(found.kept > 0
          ? [several(found.kept, 'text it would break', 'texts it would break')]
          : []),
      ]
    : [];

  return (
    <div
      className="replace"
      role="group"
      aria-label="Replace"
      // The tree's own keys and the board's are not for the field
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
      <div className="replace-line">
        <input
          ref={field}
          type="text"
          className="replace-field"
          aria-label="Replace with"
          placeholder="Replace with"
          autoComplete="off"
          spellCheck={false}
          maxLength={200}
          value={written}
          onChange={(event) => {
            setWritten(event.target.value);
            setSaid('');
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              replace();
            }
          }}
        />
        <button
          type="button"
          className="replace-do"
          disabled={busy || !found || found.objects === 0}
          onClick={replace}
        >
          Replace
        </button>
      </div>
      <div className="replace-where" role="group" aria-label="Where">
        {[false, true].map((all) => (
          <button
            key={String(all)}
            type="button"
            aria-pressed={everywhere === all}
            onClick={() => {
              setEverywhere(all);
              setSaid('');
            }}
          >
            {all ? 'All pages' : 'This page'}
          </button>
        ))}
      </div>
      <p className="replace-count" role="status">
        {said ||
          (words === ''
            ? 'Type the words to look for above'
            : !found
              ? ''
              : found.objects === 0
                ? 'Nothing to replace'
                : `${several(found.times, 'place')} in ${several(found.objects, 'object')}${
                    everywhere ? `, on ${several(found.pages, 'page')}` : ''
                  }`)}
        {!said && kept.length > 0 && <span>{` (left as they are: ${kept.join(', ')})`}</span>}
      </p>
      <p className="replace-out">
        Left out: remarks, links, formulas, what is locked, the names of databases, of variables, of
        layers and of pages.
      </p>
      <div className="replace-places">
        {[...listed].map(([id, places]) => (
          <div key={id} role="group" aria-label={titles.get(id) ?? DEFAULT_PAGE_TITLE}>
            {everywhere && <div className="tree-search-head">{titles.get(id)}</div>}
            {places.map((place, index) => (
              <button
                // A table has a place a cell
                key={`${place.kind}${String(place.id)} ${String(index)}`}
                type="button"
                className="tree-search-row replace-place"
                onClick={() => {
                  const { x, y, width, height } = place;
                  onPick({
                    page: place.page,
                    object: `${place.kind === 'arrow' ? 'a#' : '#'}${String(place.id)}`,
                    box: { x, y, width, height },
                  });
                }}
              >
                <span className="tree-search-label">
                  {leading(place.before)}
                  <del>{place.found}</del> <ins>{place.with}</ins>
                  {place.after}
                </span>
                {place.times > 1 && <span className="replace-times">{place.times}</span>}
              </button>
            ))}
          </div>
        ))}
        {found && found.places.length < found.listed && (
          <p className="tree-search-more">
            {`And ${String(found.listed - found.places.length)} more, replaced too`}
          </p>
        )}
      </div>
    </div>
  );
}
