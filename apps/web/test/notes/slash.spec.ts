// The "/" menu of a note (docs/specs/notes.md, functionality 3): the query at the cursor, the
// blocks it names and the block written in its place.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { parsedState } from '../../src/notes/parsed-state.js';
import { matchBlocks, slashChanges, slashQueryAt } from '../../src/notes/slash.js';

// The cursor where "|" is written
function stateOf(text: string): EditorState {
  const at = text.indexOf('|');
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

describe('slashQueryAt', () => {
  it('finds a slash at the start of a line or after a space', () => {
    expect(slashQueryAt(stateOf('/|'))).toEqual({ from: 0, query: '' });
    expect(slashQueryAt(stateOf('Intro\n/hea|'))).toEqual({ from: 6, query: 'hea' });
    expect(slashQueryAt(stateOf('Read this /to|'))).toEqual({ from: 10, query: 'to' });
    expect(slashQueryAt(stateOf('/heading 2|'))).toEqual({ from: 0, query: 'heading 2' });
  });

  it('leaves slashes inside words, paths and code alone', () => {
    expect(slashQueryAt(stateOf('and/or|'))).toBeNull();
    expect(slashQueryAt(stateOf('http://|'))).toBeNull();
    expect(slashQueryAt(stateOf('/api/cards|'))).toBeNull();
    expect(slashQueryAt(stateOf('```\n/|\n```'))).toBeNull();
    expect(slashQueryAt(stateOf('Run `ls /|`'))).toBeNull();
  });

  it('stops at the second word', () => {
    expect(slashQueryAt(stateOf('/a b c|'))).toBeNull();
  });
});

describe('matchBlocks', () => {
  const blocks = [
    { label: 'Heading 1', keywords: ['h1'] },
    { label: 'Bulleted list', keywords: ['ul'] },
    { label: 'To-do list', keywords: ['todo', 'task'] },
    { label: 'Table', keywords: [] },
  ];
  const labels = (query: string): string[] =>
    matchBlocks(blocks, query).map((block) => block.label);

  it('keeps every block for no query', () => {
    expect(labels('')).toEqual(['Heading 1', 'Bulleted list', 'To-do list', 'Table']);
  });

  it('matches a word of the label or a keyword, whatever the case', () => {
    expect(labels('LIST')).toEqual(['Bulleted list', 'To-do list']);
    expect(labels('h1')).toEqual(['Heading 1']);
    expect(labels('task')).toEqual(['To-do list']);
    expect(labels('zzz')).toEqual([]);
  });

  it('puts the blocks whose label starts with the query first', () => {
    expect(labels('t')).toEqual(['To-do list', 'Table']);
    expect(labels('ta')).toEqual(['Table', 'To-do list']);
  });
});

describe('slashChanges', () => {
  function apply(text: string, block: string, caret?: number): string {
    const state = stateOf(text);
    const slash = slashQueryAt(state);
    if (slash === null) {
      throw new Error('No slash');
    }
    const { changes, anchor } = slashChanges(state, slash, block, caret);
    const doc = state.update({ changes }).state.doc.toString();
    return `${doc.slice(0, anchor)}|${doc.slice(anchor)}`;
  }

  it('gives a line holding only the slash to the block', () => {
    expect(apply('Intro\n/hea|\nEnd', '## ')).toBe('Intro\n## |\nEnd');
    expect(apply('/co|', '```\n\n```', 4)).toBe('```\n|\n```');
  });

  it('keeps a quote apart from the quote above it', () => {
    expect(apply('> [!TIP] Keys\n/tog|', '> [!TOGGLE]+ ')).toBe('> [!TIP] Keys\n\n> [!TOGGLE]+ |');
    expect(apply('> Said /quo|', '> ')).toBe('> Said\n\n> |');
    expect(apply('Text\n/quo|', '> ')).toBe('Text\n> |');
  });

  it('puts the block under a line with text, the slash taken out', () => {
    expect(apply('Read this /to|', '- [ ] ')).toBe('Read this\n- [ ] |');
    expect(apply('Read /to| now', '- [ ] ')).toBe('Read now\n- [ ] |');
  });
});
