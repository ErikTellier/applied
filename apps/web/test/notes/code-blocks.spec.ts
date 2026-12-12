// The code blocks of a note (docs/specs/notes.md, functionality 3): each found with its language
// and its code, a Mermaid block among them as plain code.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { codeBlocks } from '../../src/notes/code-blocks.js';
import { parsedState } from '../../src/notes/parsed-state.js';

// The cursor where "|" is written, else at the very start
function stateOf(text: string): EditorState {
  const at = Math.max(0, text.indexOf('|'));
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

const PAGE = [
  'Intro',
  '```TS',
  'const a = 1;',
  'const b = 2;',
  '```',
  '',
  '- In a list:',
  '',
  '  ```',
  '  plain',
  '  ```',
  '',
  '```mermaid',
  'flowchart LR',
  '  A --> B',
  '```',
  'End',
].join('\n');

describe('codeBlocks', () => {
  it('finds each fenced block with its language and code', () => {
    const blocks = codeBlocks(stateOf(PAGE));
    expect(blocks.map((block) => [block.language, block.code])).toEqual([
      ['ts', 'const a = 1;\nconst b = 2;'],
      ['', '  plain'],
      ['mermaid', 'flowchart LR\n  A --> B'],
    ]);
  });

  it('reads a block not closed yet up to the end', () => {
    const [block] = codeBlocks(stateOf('```sql\nselect 1'));
    expect(block?.code).toBe('select 1');
  });
});
