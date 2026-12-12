// The callouts and toggles of a note (docs/specs/notes.md, functionality 3): their type, fold and
// head read from "> [!TIP]" quotes.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { calloutsOf } from '../../src/notes/callouts.js';
import { parsedState } from '../../src/notes/parsed-state.js';

function stateOf(doc: string): EditorState {
  const state = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
  return parsedState(state);
}

describe('calloutsOf', () => {
  it('reads the kind, the fold and where the marker ends', () => {
    const doc = [
      '> [!TIP] Use the keys',
      '> Body',
      '',
      '> [!warning]- Folded',
      '> Hidden',
      '',
      '> [!TOGGLE]+ Open toggle',
      '',
      '> [!custom]',
      '',
      '> A plain quote',
    ].join('\n');
    const state = stateOf(doc);
    const found = calloutsOf(state).map((callout) => ({
      type: callout.type,
      fold: callout.fold,
      marker: state.sliceDoc(callout.markerFrom, callout.markerTo),
      foldSign: callout.foldAt === null ? null : state.sliceDoc(callout.foldAt, callout.foldAt + 1),
      body: state.sliceDoc(callout.headTo, callout.to),
    }));
    expect(found).toEqual([
      { type: 'tip', fold: null, marker: '[!TIP] ', foldSign: null, body: '\n> Body' },
      { type: 'warning', fold: '-', marker: '[!warning]- ', foldSign: '-', body: '\n> Hidden' },
      { type: 'toggle', fold: '+', marker: '[!TOGGLE]+ ', foldSign: '+', body: '' },
      // An unknown kind reads as a note
      { type: 'note', fold: null, marker: '[!custom]', foldSign: null, body: '' },
    ]);
  });

  it('finds callouts inside lists too', () => {
    expect(calloutsOf(stateOf('- Item\n\n  > [!NOTE] Inside')).map((item) => item.type)).toEqual([
      'note',
    ]);
  });
});
