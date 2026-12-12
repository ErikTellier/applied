// The languages of a note's code blocks (docs/specs/notes.md, functionality 3): listed, searched,
// named and written after the opening fence.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { codeBlocks } from '../../src/notes/code-blocks.js';
import {
  CODE_LANGUAGES,
  findLanguages,
  languageChange,
  languageName,
} from '../../src/notes/code-language.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function state(doc: string): EditorState {
  const created = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
  return parsedState(created);
}

// The block's first line once its language is changed
function changed(doc: string, tag: string): string {
  const before = state(doc);
  const block = codeBlocks(before)[0];
  const change = block === undefined ? null : languageChange(before, block, tag);
  if (change === null) {
    return '(none)';
  }
  return before.update({ changes: change }).state.doc.line(1).text;
}

describe('code languages', () => {
  it('lists the common languages first, each written in one word', () => {
    expect(CODE_LANGUAGES.slice(0, 3).map((language) => language.tag)).toEqual(['ts', 'js', 'tsx']);
    expect(CODE_LANGUAGES.every((language) => /^\S+$/.test(language.tag))).toBe(true);
    expect(CODE_LANGUAGES.some((language) => language.tag === 'mermaid')).toBe(true);
  });

  it('finds languages by name or alias, those starting with the search first', () => {
    expect(findLanguages('bash')[0]?.name).toBe('Shell');
    expect(findLanguages('post')[0]?.name).toBe('PostgreSQL');
    const sql = findLanguages('sql').map((language) => language.name);
    expect(sql[0]).toBe('SQL');
    expect(sql).toContain('PostgreSQL');
    expect(findLanguages('zzz')).toEqual([]);
  });

  it('shows a language by its name', () => {
    expect(languageName('ts')).toBe('TypeScript');
    expect(languageName('')).toBe('Plain text');
    expect(languageName('mermaid')).toBe('Mermaid');
    expect(languageName('made-up')).toBe('made-up');
  });

  it('writes the language after the fence, what follows it kept', () => {
    expect(changed('```\ncode\n```', 'ts')).toBe('```ts');
    expect(changed('```js title=a.js\ncode\n```', 'ts')).toBe('```ts title=a.js');
    expect(changed('~~~~python\ncode\n~~~~', '')).toBe('~~~~');
  });
});
