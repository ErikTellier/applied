// A brick's text in its box (criterion 3 of docs/specs/brick.md): wrapped at words within the
// padding, the lines that do not fit cut, the last ending in "…"; drawn only when readable.
import {
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
} from '@applied/contracts/brick';
import {
  FIT_MAX_WIDTH,
  fitBox,
  layoutText,
  readable,
  TEXT_PADDING,
  textHeight,
} from '../../src/board/text-layout.js';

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

describe('layoutText with line breaks (text-editing.md, criterion 1)', () => {
  it('starts a line at each line break, an empty line kept as a gap', () => {
    expect(
      layoutText('Titre\n\nService de paiement', M, width(12), height(6), measure).lines,
    ).toEqual(['Titre', '', 'Service de', 'paiement']);
    // A break at the end is a last, empty line, as a text field shows it
    expect(layoutText('a\n', M, width(12), height(6), measure).lines).toEqual(['a', '']);
  });

  it('cuts the lines past the brick’s height, the last shown ending in an ellipsis', () => {
    expect(layoutText('un\ndeux\ntrois', M, width(12), height(2), measure).lines).toEqual([
      'un',
      'deux…',
    ]);
    expect(layoutText('un\n\ntrois', M, width(12), height(2), measure).lines).toEqual(['un', '…']);
  });

  it('gives no line for line breaks and spaces alone', () => {
    expect(layoutText(' \n \n', M, width(10), height(4), measure).lines).toEqual([]);
  });
});

describe('textHeight (text-editing.md, criterion 2)', () => {
  it('is the lines times the line height plus the padding', () => {
    expect(textHeight('Service de paiement en ligne', M, width(12), measure)).toBe(height(3));
    expect(textHeight('a\nb\n\nc', M, width(12), measure)).toBe(height(4));
  });

  it('stays within the brick’s least and largest side', () => {
    expect(textHeight('', M, width(12), measure)).toBe(MIN_BRICK_SIDE);
    expect(textHeight('a', M, width(12), measure)).toBe(Math.max(height(1), MIN_BRICK_SIDE));
    expect(textHeight('a\n'.repeat(200), M, width(12), measure)).toBe(MAX_BRICK_SIDE);
  });
});

describe('an ellipse’s text (docs/specs/ellipse.md)', () => {
  // The box of an ellipse whose inscribed rectangle is the brick of `characters` × `lines`
  const ellipse = (characters: number, lines: number): [number, number] => [
    width(characters) * Math.SQRT2,
    height(lines) * Math.SQRT2,
  ];

  it('lays the text out in the rectangle inscribed in it', () => {
    const [w, h] = ellipse(12, 2);

    expect(
      layoutText('Service de paiement en ligne', M, w, h, measure, SHAPE_ELLIPSE).lines,
    ).toEqual(['Service de', 'paiement en…']);
    // The same box as a rectangle holds more
    expect(layoutText('Service de paiement en ligne', M, w, h, measure).lines).toEqual([
      'Service de',
      'paiement en ligne',
    ]);
  });

  it('needs the height whose inscribed rectangle shows every line', () => {
    const [w] = ellipse(12, 1);

    expect(textHeight('Service de paiement en ligne', M, w, measure, SHAPE_ELLIPSE)).toBe(
      Math.ceil(height(3) * Math.SQRT2),
    );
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

describe('fitBox (docs/specs/note.md)', () => {
  // Size M, 14 units: 7 units a character
  it('leaves a box its text fits in, and never shrinks one', () => {
    expect(fitBox('Payment', 1, 176, 72, measure)).toEqual({ width: 176, height: 72 });
    expect(fitBox('', 1, 176, 72, measure)).toEqual({ width: 176, height: 72 });
    expect(fitBox('Un', 1, 600, 300, measure)).toEqual({ width: 600, height: 300 });
  });

  it('widens a box to its longest line, its height kept when one line fits', () => {
    const line = 'Payment gateway for the EU shops';
    const box = fitBox(line, 1, 176, 72, measure);

    expect(box).toEqual({ width: Math.ceil(32 * 7 + 2 * TEXT_PADDING + 0.01), height: 72 });
    // The line measured again fits the width given
    expect(layoutText(line, 1, box.width, box.height, measure).lines).toEqual([line]);
  });

  it('wraps past FIT_MAX_WIDTH and grows downward', () => {
    const text = 'mot '.repeat(30);
    const box = fitBox(text, 1, 176, 72, measure);

    expect(box.width).toBe(FIT_MAX_WIDTH);
    expect(box.height).toBe(textHeight(text, 1, FIT_MAX_WIDTH, measure));
    expect(box.height).toBeGreaterThan(72);
    // A box wider already keeps its width
    expect(fitBox(text, 1, 600, 72, measure).width).toBe(600);
  });

  it('fits an ellipse by its inscribed box', () => {
    const box = fitBox('Payment gateway', 1, 160, 100, measure, SHAPE_ELLIPSE);

    expect(box.width).toBe(Math.ceil((15 * 7 + 2 * TEXT_PADDING) * Math.SQRT2 + 0.01));
    expect(
      layoutText('Payment gateway', 1, box.width, box.height, measure, SHAPE_ELLIPSE).lines,
    ).toEqual(['Payment gateway']);
  });

  it('fits a diamond by its text box, half its width and height', () => {
    const box = fitBox('Approved?', 1, 200, 120, measure, SHAPE_DIAMOND);

    expect(box.width).toBeGreaterThanOrEqual(2 * (9 * 7 + 2 * TEXT_PADDING));
    expect(layoutText('Approved?', 1, box.width, box.height, measure, SHAPE_DIAMOND).lines).toEqual(
      ['Approved?'],
    );
    // The same text needs a larger diamond than ellipse
    expect(fitBox('Approved?', 1, 40, 40, measure, SHAPE_DIAMOND).width).toBeGreaterThan(
      fitBox('Approved?', 1, 40, 40, measure, SHAPE_ELLIPSE).width,
    );
  });

  it('keeps a note’s width, but for a word wider than it, and grows it downward', () => {
    const sentence = 'Call the client back on Tuesday about the refunds';
    const box = fitBox(sentence, 2, 200, 200, measure, SHAPE_NOTE);

    expect(box.width).toBe(200);
    expect(box.height).toBe(Math.max(200, textHeight(sentence, 2, 200, measure, SHAPE_NOTE)));
    // 25 characters at size L, 9 units each
    expect(fitBox('Anticonstitutionnellement', 2, 200, 200, measure, SHAPE_NOTE).width).toBe(
      Math.ceil(25 * 9 + 2 * TEXT_PADDING + 0.01),
    );
  });

  it('keeps within MAX_BRICK_SIDE', () => {
    const box = fitBox('mot '.repeat(125), 3, 40, 40, measure);

    expect(box.width).toBe(FIT_MAX_WIDTH);
    expect(box.height).toBeLessThanOrEqual(MAX_BRICK_SIDE);
  });
});
