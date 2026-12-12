// The dates of a note (docs/specs/notes.md, functionality 3): "@2026-11-15" read and labelled, the
// "@" query and the days it offers.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { dateChoices, dateLabel, dateQueryAt, dayOf, inlineDates } from '../../src/notes/dates.js';
import { parsedState } from '../../src/notes/parsed-state.js';

// Saturday, October 31, 2026
const NOW = new Date(2026, 9, 31, 15, 30);

// The cursor where "|" is written, else at the end
function stateOf(text: string): EditorState {
  const at = text.includes('|') ? text.indexOf('|') : text.length;
  const doc = text.replace('|', '');
  const state = EditorState.create({
    doc,
    selection: { anchor: at },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

describe('dates', () => {
  it('reads days that exist', () => {
    expect(dayOf('2026-11-15')?.getDate()).toBe(15);
    expect(dayOf('2026-02-30')).toBeNull();
    expect(dayOf('15/11/2026')).toBeNull();
  });

  it('names near days, and the year only when it is another', () => {
    expect(dateLabel('2026-10-31', NOW)).toBe('Today');
    expect(dateLabel('2026-11-01', NOW)).toBe('Tomorrow');
    expect(dateLabel('2026-10-30', NOW)).toBe('Yesterday');
    expect(dateLabel('2026-11-15', NOW)).toBe('Sun, Nov 15');
    expect(dateLabel('2027-01-04', NOW)).toBe('Mon, Jan 4, 2027');
  });

  it('finds the dates of the text, not those in code, links or addresses', () => {
    const state = stateOf(
      '@2026-11-15 and [on @2026-11-16](https://x.y)\n```\n@2026-11-17\n```\na@2026-11-18',
    );
    expect(inlineDates(state).map((date) => date.date)).toEqual(['2026-11-15']);
  });

  it('leaves out the code of a long page, past what a new state has parsed', () => {
    const doc = `${'Some text\n\n'.repeat(500)}\`\`\`\n@2026-11-17\n\`\`\`\n@2026-11-15`;
    const state = EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) });
    // The parse is done, yet syntaxTree still stops where the state's own parse did
    ensureSyntaxTree(state, doc.length, 5000);
    expect(syntaxTree(state).length).toBeLessThan(doc.indexOf('@'));
    expect(inlineDates(state).map((date) => date.date)).toEqual(['2026-11-15']);
  });

  it('finds "@query" after a space or at the start of a line, not in a word', () => {
    expect(dateQueryAt(stateOf('Due @tom'))).toEqual({ from: 4, query: 'tom' });
    expect(dateQueryAt(stateOf('@'))).toEqual({ from: 0, query: '' });
    expect(dateQueryAt(stateOf('me@home'))).toBeNull();
    expect(dateQueryAt(stateOf('`@to`|'))).toBeNull();
  });

  it('offers near days, weekdays once typed, and a day typed in full', () => {
    expect(dateChoices('', NOW)).toEqual([
      { label: 'Today', date: '2026-10-31' },
      { label: 'Tomorrow', date: '2026-11-01' },
      { label: 'Yesterday', date: '2026-10-30' },
      { label: 'Next week', date: '2026-11-07' },
    ]);
    expect(dateChoices('t', NOW).map((choice) => choice.label)).toEqual([
      'Today',
      'Tomorrow',
      'Tuesday',
      'Thursday',
    ]);
    // Today's weekday, a week on
    expect(dateChoices('sat', NOW)).toEqual([{ label: 'Saturday', date: '2026-11-07' }]);
    expect(dateChoices('mon', NOW)).toEqual([{ label: 'Monday', date: '2026-11-02' }]);
    expect(dateChoices('week', NOW)).toEqual([{ label: 'Next week', date: '2026-11-07' }]);
    expect(dateChoices('2026-12-24', NOW)).toEqual([{ label: 'Thu, Dec 24', date: '2026-12-24' }]);
    expect(dateChoices('soon', NOW)).toEqual([]);
  });
});
