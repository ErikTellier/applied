// A text's looks past its font (docs/specs/inspector-looks.md, items 13 to 17): its case, drawn only,
// on the words the server's own test reads too (text_looks.rs); the space between its letters, none
// after the last; its place from top to bottom.
import { drawnCase, placedDown, spacedMeasure } from '../../src/board/text-looks.js';

const measure = (text: string): number => Array.from(text).length * 0.5;

describe('drawnCase', () => {
  it('draws capitals, small letters and the first letter of each word', () => {
    expect(drawnCase('étape, straße', 'upper')).toBe('ÉTAPE, STRASSE');
    expect(drawnCase('ÉTAPE 2', 'lower')).toBe('étape 2');
    expect(drawnCase("l'été à saint-jean, 3 JOURS", 'title')).toBe("L'été À Saint-Jean, 3 JOURS");
    expect(drawnCase('As Typed', undefined)).toBe('As Typed');
  });
});

describe('spacedMeasure', () => {
  it('adds the space after each letter but the last, and is the font’s own without one', () => {
    const spaced = spacedMeasure(measure, 10);

    expect(spaced('abc', 0)).toBeCloseTo(1.7);
    expect(spaced('a', 0)).toBe(0.5);
    expect(spaced('', 0)).toBe(0);
    expect(spacedMeasure(measure, undefined)).toBe(measure);
  });
});

describe('placedDown', () => {
  it('puts the lines at the top, in the middle or at the bottom, never past the room', () => {
    expect(placedDown('top', 100, 20)).toBe(-40);
    expect(placedDown(undefined, 100, 20)).toBe(0);
    expect(placedDown('middle', 100, 20)).toBe(0);
    expect(placedDown('bottom', 100, 20)).toBe(40);
    expect(placedDown('bottom', 100, 120)).toBe(0);
  });
});
