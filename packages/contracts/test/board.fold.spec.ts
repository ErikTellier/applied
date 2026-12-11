// The search's fold (board.fold.ts): where the words typed lie in a text as written, however it
// is accented or cased, its marks and its letters written out counted as in the text.
import { foldText, foundIn } from '../src/board.fold.js';

describe('foundIn', () => {
  it('finds the words however they are accented, where they are written', () => {
    expect(foundIn('La Réunion du lundi', 'reunion')).toEqual([3, 10]);
    expect(foundIn('Straße 12', 'strasse')).toEqual([0, 6]);
    expect(foundIn('Œuvre', 'oe')).toEqual([0, 1]);
    expect(foundIn('été', 'ete')).toEqual([0, 3]);
    // Combining accents: the letter and its mark found together
    expect(foundIn('été', 'ete')).toEqual([0, 5]);
    expect(foundIn('😀 smile', 'smile')).toEqual([3, 8]);
  });

  it('finds nothing for a text without the words, or for no words', () => {
    expect(foundIn('Order service', 'payment')).toBeUndefined();
    expect(foundIn('Order service', '   ')).toBeUndefined();
  });

  it('folds as the fixtures say', () => {
    expect(foldText('RÉUNION du Comité')).toBe('reunion du comite');
  });
});
