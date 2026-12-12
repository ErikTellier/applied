// Find and replace in a note (docs/specs/notes.md, functionality 3): a bar over its text, the
// matches counted and highlighted, Enter and Shift+Enter from one to the next. Ctrl+H opens it:
// Ctrl+F is the project's search (ui/search-box.tsx), which finds the words in every page.
import {
  closeSearchPanel,
  findNext,
  findPrevious,
  getSearchQuery,
  openSearchPanel,
  replaceAll,
  replaceNext,
  search,
  SearchQuery,
  setSearchQuery,
} from '@codemirror/search';
import type { EditorState, Extension } from '@codemirror/state';
import {
  keymap,
  runScopeHandlers,
  type EditorView,
  type Panel,
  type ViewUpdate,
} from '@codemirror/view';

// Matches counted at most
const MAX_COUNT = 1000;

/**
 * matchCount
 *
 * Args:    state: the editor's state; query: the search
 * Returns: how many matches there are (up to MAX_COUNT) and which one is selected, 0 when none is
 * Purpose: the bar's "2 of 5"
 */
export function matchCount(
  state: EditorState,
  query: SearchQuery,
): { count: number; current: number } {
  if (!query.valid || query.search === '') {
    return { count: 0, current: 0 };
  }
  const { from, to } = state.selection.main;
  const cursor = query.getCursor(state);
  let count = 0;
  let current = 0;
  for (let next = cursor.next(); !next.done && count < MAX_COUNT; next = cursor.next()) {
    count += 1;
    if (next.value.from === from && next.value.to === to) {
      current = count;
    }
  }
  return { count, current };
}

// Opened for replacing, by the next bar made for this editor
const withReplace = new WeakSet<EditorView>();
// The bar open on each editor
const bars = new WeakMap<EditorView, FindBar>();

function button(label: string, text: string, className = 'cm-find-button'): HTMLButtonElement {
  const element = document.createElement('button');
  element.type = 'button';
  element.className = className;
  element.textContent = text;
  element.title = label;
  element.setAttribute('aria-label', label);
  return element;
}

class FindBar implements Panel {
  readonly dom: HTMLElement;
  readonly top = true;
  private readonly view: EditorView;
  private readonly find: HTMLInputElement;
  private readonly replace: HTMLInputElement;
  private readonly count: HTMLElement;
  private readonly replaceRow: HTMLElement;
  private readonly toggles: Record<'caseSensitive' | 'regexp' | 'wholeWord', HTMLButtonElement>;
  private readonly showReplace: HTMLButtonElement;
  private query: SearchQuery;

  constructor(view: EditorView) {
    this.view = view;
    this.query = getSearchQuery(view.state);
    this.dom = document.createElement('div');
    this.dom.className = 'cm-find-bar';
    this.dom.setAttribute('role', 'search');
    this.dom.setAttribute('aria-label', 'Find in the note');

    this.find = document.createElement('input');
    this.find.className = 'cm-find-input';
    this.find.placeholder = 'Find';
    this.find.setAttribute('aria-label', 'Find');
    this.find.setAttribute('main-field', 'true');
    this.find.value = this.query.search;
    this.count = document.createElement('span');
    this.count.className = 'cm-find-count';
    this.count.setAttribute('aria-live', 'polite');

    const previous = button('Previous match', '↑');
    const next = button('Next match', '↓');
    this.toggles = {
      caseSensitive: button('Match case', 'Aa', 'cm-find-toggle'),
      regexp: button('Regular expression', '.*', 'cm-find-toggle'),
      wholeWord: button('Whole word', 'W', 'cm-find-toggle'),
    };
    const showReplace = button('Replace', '⇄', 'cm-find-toggle');
    this.showReplace = showReplace;
    const close = button('Close', '✕');

    this.replace = document.createElement('input');
    this.replace.className = 'cm-find-input';
    this.replace.placeholder = 'Replace with';
    this.replace.setAttribute('aria-label', 'Replace with');
    this.replace.value = this.query.replace;
    const replaceOne = button('Replace', 'Replace', 'cm-find-text-button');
    const replaceEvery = button('Replace all', 'All', 'cm-find-text-button');

    const findRow = document.createElement('div');
    findRow.className = 'cm-find-row';
    findRow.append(
      this.find,
      this.count,
      previous,
      next,
      this.toggles.caseSensitive,
      this.toggles.regexp,
      this.toggles.wholeWord,
      showReplace,
      close,
    );
    this.replaceRow = document.createElement('div');
    this.replaceRow.className = 'cm-find-row';
    this.replaceRow.append(this.replace, replaceOne, replaceEvery);
    this.replaceRow.hidden = !withReplace.has(view);
    withReplace.delete(view);
    showReplace.setAttribute('aria-pressed', String(!this.replaceRow.hidden));
    this.dom.append(findRow, this.replaceRow);

    // Ctrl+H, F3 and Ctrl+G from the fields too
    this.dom.addEventListener('keydown', (event) => {
      if (runScopeHandlers(view, event, 'search-panel')) {
        event.preventDefault();
      }
    });
    // The buttons keep the focus where it is
    this.dom.addEventListener('mousedown', (event) => {
      if (event.target instanceof HTMLButtonElement) {
        event.preventDefault();
      }
    });
    this.find.addEventListener('input', () => {
      this.commit();
    });
    this.replace.addEventListener('input', () => {
      this.commit();
    });
    this.find.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        (event.shiftKey ? findPrevious : findNext)(view);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    });
    this.replace.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        replaceNext(view);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.close();
      }
    });
    previous.addEventListener('click', () => findPrevious(view));
    next.addEventListener('click', () => findNext(view));
    for (const key of ['caseSensitive', 'regexp', 'wholeWord'] as const) {
      this.toggles[key].addEventListener('click', () => {
        this.commit({ [key]: !this.query[key] });
      });
    }
    showReplace.addEventListener('click', () => {
      this.toggleReplace(this.replaceRow.hidden === true);
    });
    replaceOne.addEventListener('click', () => replaceNext(view));
    replaceEvery.addEventListener('click', () => replaceAll(view));
    close.addEventListener('click', () => {
      this.close();
    });
    this.refresh();
  }

  // Mounted: the field to type in takes the focus
  mount(): void {
    bars.set(this.view, this);
    this.focus();
  }

  destroy(): void {
    bars.delete(this.view);
  }

  // Opened again: the replace field shown when asked, the field to type in focused
  reopen(replace: boolean): void {
    if (replace) {
      this.toggleReplace(true);
    } else {
      this.focus();
    }
  }

  private focus(): void {
    if (this.replaceRow.hidden) {
      this.find.focus();
      this.find.select();
    } else {
      this.replace.focus();
      this.replace.select();
    }
  }

  private toggleReplace(shown: boolean): void {
    this.replaceRow.hidden = !shown;
    this.showReplace.setAttribute('aria-pressed', String(shown));
    this.focus();
  }

  update(update: ViewUpdate): void {
    const query = getSearchQuery(update.state);
    if (!query.eq(this.query)) {
      this.query = query;
      if (document.activeElement !== this.find) {
        this.find.value = query.search;
      }
      if (document.activeElement !== this.replace) {
        this.replace.value = query.replace;
      }
    }
    if (
      update.docChanged ||
      update.selectionSet ||
      !query.eq(this.query) ||
      update.transactions.length > 0
    ) {
      this.refresh();
    }
  }

  // A new query from the fields and the toggles
  private commit(
    toggles: Partial<Record<'caseSensitive' | 'regexp' | 'wholeWord', boolean>> = {},
  ): void {
    const query = new SearchQuery({
      search: this.find.value,
      replace: this.replace.value,
      caseSensitive: toggles.caseSensitive ?? this.query.caseSensitive,
      regexp: toggles.regexp ?? this.query.regexp,
      wholeWord: toggles.wholeWord ?? this.query.wholeWord,
    });
    if (!query.eq(this.query)) {
      this.query = query;
      this.view.dispatch({ effects: setSearchQuery.of(query) });
      this.refresh();
    }
  }

  private refresh(): void {
    for (const key of ['caseSensitive', 'regexp', 'wholeWord'] as const) {
      this.toggles[key].setAttribute('aria-pressed', String(this.query[key]));
    }
    const { count, current } = matchCount(this.view.state, this.query);
    this.dom.classList.toggle('cm-find-none', this.query.search !== '' && count === 0);
    this.count.textContent =
      this.query.search === ''
        ? ''
        : !this.query.valid
          ? 'Invalid'
          : count === 0
            ? 'No results'
            : `${current === 0 ? '–' : String(current)} of ${count >= MAX_COUNT ? `${String(MAX_COUNT)}+` : String(count)}`;
  }

  private close(): void {
    closeSearchPanel(this.view);
    this.view.focus();
  }
}

/**
 * openFind
 *
 * Args:    view: the editor; replace: whether the replace field shows too
 * Returns: nothing: the bar opens, or takes the focus again when open
 * Purpose: Ctrl+H and the editor's own commands
 */
export function openFind(view: EditorView, replace = false): void {
  const bar = bars.get(view);
  if (bar !== undefined) {
    bar.reopen(replace);
    return;
  }
  if (replace) {
    withReplace.add(view);
  }
  openSearchPanel(view);
}

/**
 * findReplace
 *
 * Args:    none
 * Returns: the extension of the find bar and its keys (Ctrl+H, F3, Ctrl+G), Ctrl+F left to the
 *          project's search
 * Purpose: find and replace inside a note
 */
export function findReplace(): Extension {
  return [
    search({ top: true, createPanel: (view) => new FindBar(view) }),
    keymap.of([
      {
        key: 'Mod-h',
        run: (view) => {
          openFind(view, true);
          return true;
        },
        scope: 'editor search-panel',
      },
      { key: 'F3', run: findNext, shift: findPrevious, scope: 'editor search-panel' },
      { key: 'Mod-g', run: findNext, shift: findPrevious, scope: 'editor search-panel' },
    ]),
  ];
}
