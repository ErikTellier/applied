// What typing turns into in a note (docs/specs/notes.md, functionality 3): arrows and emoji, the
// ":" query, and the words of a note counted.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { emojiOf, matchShortcodes } from '../../src/notes/emoji-shortcodes.js';
import { parsedState } from '../../src/notes/parsed-state.js';
import { emojiQueryAt, typedReplacement } from '../../src/notes/typing.js';
import { readingMinutes, wordCount, wordCountLabel } from '../../src/notes/word-count.js';

// The cursor at the end
function stateOf(doc: string): EditorState {
  const state = EditorState.create({
    doc,
    selection: { anchor: doc.length },
    extensions: markdown({ base: markdownLanguage }),
  });
  return parsedState(state);
}

// The text once the character is typed at its end, turned into what it turns into
function typed(doc: string, text: string): string {
  const state = stateOf(doc);
  const replacement = typedReplacement(state, doc.length, text);
  const after = doc + text;
  return replacement === null
    ? after
    : after.slice(0, replacement.from) + replacement.insert + after.slice(replacement.to);
}

describe('typing', () => {
  it('turns arrows typed into their symbol', () => {
    expect(typed('a -', '>')).toBe('a →');
    expect(typed('a =', '>')).toBe('a ⇒');
    expect(typed('a <', '-')).toBe('a ←');
    expect(typed('a ←', '>')).toBe('a ↔');
    expect(typed('a >', '>')).toBe('a >>');
    expect(typed('`a -', '>')).toBe('`a ->');
    expect(typed('```\na -', '>')).toBe('```\na ->');
  });

  it('turns a short code into its emoji once closed', () => {
    expect(typed('Ship it :rocket', ':')).toBe('Ship it 🚀');
    expect(typed(':tada', ':')).toBe('🎉');
    expect(typed('(:+1', ':')).toBe('(👍');
    expect(typed('Ship it :nothing', ':')).toBe('Ship it :nothing:');
    expect(typed('at 10:100', ':')).toBe('at 10:100:');
    expect(typed('`:rocket', ':')).toBe('`:rocket:');
  });

  it('finds ":query" after a space, not in a time nor after a word', () => {
    expect(emojiQueryAt(stateOf('Ship :roc'))).toEqual({ from: 5, query: 'roc' });
    expect(emojiQueryAt(stateOf('Note:ab'))).toBeNull();
    expect(emojiQueryAt(stateOf('12:30'))).toBeNull();
  });

  it('lists the short codes a query names, those starting with it first', () => {
    expect(emojiOf('rocket')).toBe('🚀');
    expect(emojiOf('toString')).toBeNull();
    expect(matchShortcodes('roc')[0]).toEqual({ code: 'rocket', emoji: '🚀' });
    expect(matchShortcodes('check').map((item) => item.code)).toContain('white_check_mark');
    expect(matchShortcodes('')).toEqual([]);
  });
});

describe('word count', () => {
  it('counts the words as read, not link addresses, images nor marks', () => {
    expect(wordCount('# Title\n\n- **Bold** and [a link](https://x.y/z) here')).toBe(6);
    expect(wordCount("It's a well-known fact ![pic](a.png) <!-- hidden -->")).toBe(4);
    expect(wordCount('')).toBe(0);
    // Formulas left out, prices kept
    expect(wordCount('Area $\\pi r^2$ costs $5 and $10\n$$\nx^2 + y^2\n$$')).toBe(5);
  });

  it('gives the minutes to read, at least one', () => {
    expect(readingMinutes(0)).toBe(0);
    expect(readingMinutes(10)).toBe(1);
    expect(readingMinutes(660)).toBe(3);
    expect(wordCountLabel(1)).toBe('1 word · 1 min read');
    expect(wordCountLabel(440)).toBe('440 words · 2 min read');
  });
});
