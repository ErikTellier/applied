// A brick's text in its box (criterion 3 of docs/specs/brick.md): wrapped at words within the
// padding, the lines that do not fit cut, the last ending in "…"; drawn only when readable.
import { layoutText, readable, TEXT_PADDING } from '../../src/board/text-layout.js';

// A monospaced font: every character half the font size wide
const measure = (text: string): number => Array.from(text).length * 0.5;

// Size M (14 units): a character 7 units wide, a line 20 units high
const M = 1;

// A brick whose room holds `characters` characters of size M and `lines` lines
const width = (characters: number): number => characters * 7 + 2 * TEXT_PADDING;
const height = (lines: number): number => lines * 20 + 2 * TEXT_PADDING;

describe('layoutText', () => {
  it('keeps a text that fits on one line, at the size asked', () => {
    expect(layoutText('API passerelle', M, width(20), height(2), measure)).toEqual({
      lines: ['API passerelle'],
      fontSize: 14,
      lineHeight: 20,
    });
  });

  it('wraps at words, never inside one that fits', () => {
    expect(
      layoutText('Service de paiement en ligne', M, width(12), height(4), measure).lines,
    ).toEqual(['Service de', 'paiement en', 'ligne']);
  });

  it('cuts the lines that do not fit, the last shown ending in an ellipsis', () => {
    expect(
      layoutText('Service de paiement en ligne', M, width(12), height(2), measure).lines,
    ).toEqual(['Service de', 'paiement en…']);
    // Cut at the character, as a browser's ellipsis does
    expect(layoutText('un deux trois', M, width(7), height(1), measure).lines).toEqual(['un deu…']);
  });

  it('stops wrapping once the lines no longer fit', () => {
    expect(layoutText('aa bb cc dd ee', M, width(3), height(1), measure).lines).toEqual(['aa…']);
  });

  it('cuts a word wider than the room, with an ellipsis', () => {
    expect(layoutText('Anticonstitutionnellement', M, width(8), height(3), measure).lines).toEqual([
      'Anticon…',
    ]);
  });

  it('gives one line at least, however small the brick', () => {
    expect(layoutText('Client web', M, 40, 40, measure).lines).toHaveLength(1);
  });

  it('gives no line for an empty text, or one of spaces', () => {
    expect(layoutText('', M, width(10), height(2), measure).lines).toEqual([]);
    expect(layoutText('   ', M, width(10), height(2), measure).lines).toEqual([]);
  });

  it('sizes the text by its size: S, M, L, XL', () => {
    expect([0, 1, 2, 3].map((size) => layoutText('a', size, 400, 400, measure).fontSize)).toEqual([
      12, 14, 18, 24,
    ]);
    // An unknown size is drawn at M
    expect(layoutText('a', 9, 400, 400, measure).fontSize).toBe(14);
  });
});

describe('readable', () => {
  it('draws a text from 3 pixels high on the screen', () => {
    // Size S, 12 units: from zoom 25 %
    expect(readable(0, 0.25)).toBe(true);
    expect(readable(0, 0.24)).toBe(false);
    // Size XL, 24 units: from zoom 12.5 %
    expect(readable(3, 0.125)).toBe(true);
  });
});
