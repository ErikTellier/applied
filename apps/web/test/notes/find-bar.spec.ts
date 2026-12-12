// The find bar of a note (docs/specs/notes.md, functionality 3): its matches counted and the
// selected one told.
import { SearchQuery } from '@codemirror/search';
import { EditorSelection, EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { matchCount } from '../../src/notes/find-bar.js';

describe('matchCount', () => {
  const doc = 'One fish two fish red fish\nblue Fish';

  it('counts the matches and tells which one is selected', () => {
    const state = EditorState.create({ doc, selection: EditorSelection.single(13, 17) });
    expect(matchCount(state, new SearchQuery({ search: 'fish' }))).toEqual({
      count: 4,
      current: 2,
    });
    expect(matchCount(state, new SearchQuery({ search: 'fish', caseSensitive: true }))).toEqual({
      count: 3,
      current: 2,
    });
  });

  it('counts none for an empty or invalid search, and none selected for a cursor', () => {
    const state = EditorState.create({ doc });
    expect(matchCount(state, new SearchQuery({ search: '' }))).toEqual({ count: 0, current: 0 });
    expect(matchCount(state, new SearchQuery({ search: '(', regexp: true }))).toEqual({
      count: 0,
      current: 0,
    });
    expect(matchCount(state, new SearchQuery({ search: String.raw`f\w+`, regexp: true }))).toEqual({
      count: 4,
      current: 0,
    });
  });
});
