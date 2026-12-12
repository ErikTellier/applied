// Where a note was scrolled to, read back from its history entry (docs/specs/notes.md, As built):
// the note's own, none for another page's or an entry that kept none.
import { describe, expect, it } from 'vitest';
import { keptScroll } from '../../src/ui/note-page.js';

describe('keptScroll', () => {
  it("reads the note's own scroll, and 0 for another's or none", () => {
    const state = { depth: 2, noteScroll: { page: 26, top: 300 } };

    expect(keptScroll(26, state)).toBe(300);
    expect(keptScroll(25, state)).toBe(0);
    expect(keptScroll(26, { depth: 2 })).toBe(0);
    expect(keptScroll(26, null)).toBe(0);
  });
});
