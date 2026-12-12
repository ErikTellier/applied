// The language of a note's code block (docs/specs/notes.md, functionality 3) picked from a list,
// searched by name or alias, rather than typed after its fence.
import { LanguageDescription } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';
import type { CodeBlock } from './code-blocks.js';

export interface CodeLanguage {
  name: string;
  // Written after the fence: the shortest alias in one word
  tag: string;
  // What a search finds it by
  terms: string[];
}

// Shown first, in this order
const COMMON = [
  'ts',
  'js',
  'tsx',
  'json',
  'sql',
  'sh',
  'python',
  'html',
  'css',
  'yml',
  'markdown',
  'java',
  'go',
  'rust',
  'cs',
  'php',
  'dockerfile',
];

function tagOf(language: LanguageDescription): string | null {
  const words = [...language.alias, language.name.toLowerCase()].filter((word) =>
    /^\S+$/.test(word),
  );
  words.sort((a, b) => a.length - b.length);
  return words[0] ?? null;
}

/** The languages a block can be written in, the common ones first. */
export const CODE_LANGUAGES: readonly CodeLanguage[] = (() => {
  const all: CodeLanguage[] = [];
  for (const language of languages) {
    const tag = tagOf(language);
    if (tag !== null) {
      all.push({
        name: language.name,
        tag,
        terms: [language.name.toLowerCase(), ...language.alias],
      });
    }
  }
  // Not in CodeMirror's list; shown as code, so that a block written for another tool keeps its name
  all.push({ name: 'Mermaid', tag: 'mermaid', terms: ['mermaid', 'diagram'] });
  const rank = (language: CodeLanguage): number => {
    const at = COMMON.indexOf(language.tag);
    return at === -1 ? COMMON.length : at;
  };
  return all.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
})();

/**
 * findLanguages
 *
 * Args:    query: what was typed in the list's search
 * Returns: the languages whose name or an alias starts with it first, then those holding it
 * Purpose: the list of languages narrowed as the user types
 */
export function findLanguages(query: string): CodeLanguage[] {
  const term = query.trim().toLowerCase();
  if (term === '') {
    return [...CODE_LANGUAGES];
  }
  const starting = CODE_LANGUAGES.filter((language) =>
    language.terms.some((word) => word.startsWith(term)),
  );
  const containing = CODE_LANGUAGES.filter(
    (language) =>
      !starting.includes(language) && language.terms.some((word) => word.includes(term)),
  );
  return [...starting, ...containing];
}

/**
 * languageName
 *
 * Args:    language: a block's language as written after its fence
 * Returns: the name it is shown by ("TypeScript" for "ts"), "Plain text" for none, as written when
 *          unknown
 * Purpose: the block's language button
 */
export function languageName(language: string): string {
  if (language === '') {
    return 'Plain text';
  }
  if (language === 'mermaid') {
    return 'Mermaid';
  }
  return LanguageDescription.matchLanguageName(languages, language, false)?.name ?? language;
}

/**
 * languageChange
 *
 * Args:    state: the editor's state; block: a code block; tag: the language picked
 * Returns: the change writing the tag after the block's opening fence (what follows it kept); null
 *          when the fence cannot be read
 * Purpose: a language picked from the list
 */
export function languageChange(
  state: EditorState,
  block: CodeBlock,
  tag: string,
): { from: number; to: number; insert: string } | null {
  const line = state.doc.lineAt(block.from);
  const fence = /^(\s*(?:`{3,}|~{3,}))(.*)$/.exec(line.text);
  if (fence === null) {
    return null;
  }
  const opening = fence[1] ?? '';
  const words = (fence[2] ?? '').trim().split(/\s+/).filter(Boolean);
  const info = [tag, ...words.slice(1)].filter(Boolean).join(' ');
  return { from: line.from + opening.length, to: line.to, insert: info };
}

/**
 * openLanguageMenu
 *
 * Args:    view: the editor; anchor: the language button; blockAt: the block the button stands for,
 *          read when a language is picked
 * Returns: nothing: the list is shown under the button, its search focused
 * Purpose: the language button's click
 */
export function openLanguageMenu(
  view: EditorView,
  anchor: HTMLElement,
  blockAt: () => CodeBlock | null,
): void {
  document.querySelector('.cm-language-menu')?.remove();
  const menu = document.createElement('div');
  menu.className = 'cm-language-menu';
  const search = document.createElement('input');
  search.className = 'cm-language-search';
  search.placeholder = 'Search languages';
  search.setAttribute('aria-label', 'Search languages');
  search.setAttribute('role', 'combobox');
  search.setAttribute('aria-expanded', 'true');
  search.setAttribute('aria-controls', 'cm-language-list');
  const list = document.createElement('div');
  list.className = 'cm-language-list';
  list.id = 'cm-language-list';
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Languages');
  menu.append(search, list);

  const current = blockAt()?.language ?? '';
  let shown: { name: string; tag: string }[] = [];
  let active = 0;

  function pick(tag: string): void {
    const block = blockAt();
    close();
    const change = block === null ? null : languageChange(view.state, block, tag);
    if (block !== null && change !== null) {
      // The cursor in the code, to write it
      const changes = view.state.changes(change);
      view.dispatch({
        changes,
        selection: { anchor: changes.mapPos(block.codeFrom, 1) },
        userEvent: 'input',
      });
    }
    view.focus();
  }

  function draw(): void {
    const found = findLanguages(search.value);
    shown = [
      ...(search.value.trim() === '' || 'plain text'.includes(search.value.trim().toLowerCase())
        ? [{ name: 'Plain text', tag: '' }]
        : []),
      ...found,
    ];
    active = Math.min(active, Math.max(0, shown.length - 1));
    list.replaceChildren(
      ...shown.map((language, index) => {
        const option = document.createElement('div');
        option.className = 'cm-language-option';
        option.id = `cm-language-${String(index)}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(index === active));
        option.textContent = language.name;
        if (
          language.tag === current ||
          (language.tag !== '' && languageName(current) === language.name)
        ) {
          option.classList.add('current');
        }
        option.addEventListener('mousedown', (event) => {
          event.preventDefault();
          pick(language.tag);
        });
        return option;
      }),
    );
    if (shown.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cm-language-empty';
      empty.textContent = 'No language found';
      list.append(empty);
    }
    search.setAttribute(
      'aria-activedescendant',
      shown.length === 0 ? '' : `cm-language-${String(active)}`,
    );
    list.querySelector(`#cm-language-${String(active)}`)?.scrollIntoView({ block: 'nearest' });
  }

  search.addEventListener('input', () => {
    active = 0;
    draw();
  });
  search.addEventListener('keydown', (event) => {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      active = shown.length === 0 ? 0 : (active + step + shown.length) % shown.length;
      draw();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const chosen = shown[active];
      if (chosen !== undefined) {
        pick(chosen.tag);
      }
    } else if (event.key === 'Escape') {
      event.preventDefault();
      close();
      view.focus();
    }
  });

  const onPointerDown = (event: PointerEvent): void => {
    if (!(event.target instanceof Node) || !menu.contains(event.target)) {
      close();
    }
  };
  function close(): void {
    menu.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
  }
  document.addEventListener('pointerdown', onPointerDown, true);

  // Over the page, not in the editor, which would cut it off; kept within the window
  const box = anchor.getBoundingClientRect();
  menu.style.top = `${String(box.bottom + 4)}px`;
  menu.style.left = `${String(Math.max(8, Math.min(box.right - 220, window.innerWidth - 228)))}px`;
  document.body.append(menu);
  draw();
  const height = menu.getBoundingClientRect().height;
  if (box.bottom + 4 + height > window.innerHeight - 8) {
    menu.style.top = `${String(Math.max(8, box.top - height - 4))}px`;
  }
  search.focus();
}
