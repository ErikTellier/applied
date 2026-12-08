// A board's title (docs/specs/interface-shell.md, criterion 6): trimmed, 1 to 100 characters.
import { MAX_TITLE_LENGTH, parseTitle, TitleError } from '../src/board.title.js';

describe('parseTitle', () => {
  it('keeps a title trimmed', () => {
    expect(parseTitle({ title: '  Architecture du paiement ' })).toBe('Architecture du paiement');
  });

  it('counts code points, so 100 accented or emoji characters pass', () => {
    expect(parseTitle({ title: 'é'.repeat(MAX_TITLE_LENGTH) })).toHaveLength(MAX_TITLE_LENGTH);
    expect(Array.from(parseTitle({ title: '🙂'.repeat(MAX_TITLE_LENGTH) }))).toHaveLength(
      MAX_TITLE_LENGTH,
    );
  });

  it('refuses an empty title, a longer one, or one that is not a string', () => {
    for (const body of [
      { title: '' },
      { title: '   ' },
      { title: 'a'.repeat(MAX_TITLE_LENGTH + 1) },
      { title: 3 },
      {},
      null,
      'titre',
    ]) {
      expect(() => parseTitle(body)).toThrow(TitleError);
    }
  });
});
