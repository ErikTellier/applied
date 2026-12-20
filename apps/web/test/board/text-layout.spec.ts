// A brick's text in its box (criterion 3 of docs/specs/brick.md): wrapped at words within the
// padding, the lines that do not fit cut, the last ending in "…"; drawn only when readable. Its
// lines aligned, its eight sizes, and a free text's box (docs/specs/free-text.md); a frame's title
// (docs/specs/frames.md).
import {
  ALIGN_CENTER,
  ALIGN_LEFT,
  ALIGN_RIGHT,
  fontOf,
  FRAME_TITLE_GAP,
  MAX_BRICK_SIDE,
  MIN_BRICK_SIDE,
  MIN_TEXT_SIDE,
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_FRAME,
  SHAPE_NOTE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import {
  FIT_MAX_WIDTH,
  fitBox,
  fitFreeText,
  layoutLabel,
  FREE_TEXT_PADDING,
  layoutText,
  lineStart,
  readable,
  TEXT_PADDING,
  textHeight,
  titleBox,
  titleGrowth,
  TITLE_MAX_GROWTH,
  TITLE_MIN_PX,
} from '../../src/board/text-layout.js';
import { FIGURE_TRIANGLE, packFreeLook } from '@applied/contracts/look';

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
      align: ALIGN_CENTER,
      room: 140,
      offsetY: 0,
      face: 0,
      padding: TEXT_PADDING,
    });
  });

  it('wraps at words, never inside one that fits', () => {
    expect(
      layoutText('Service de paiement en ligne', M, width(12), height(4), measure).lines,
    ).toEqual(['Service de', 'paiement en', 'ligne']);
  });

  it('cuts the lines that do not fit, the last shown ending in an ellipsis', () => {
    expect(
      layoutText('Service de paiement en ligne, sur reçu', M, width(12), height(2), measure).lines,
    ).toEqual(['Service de', 'paiement en…']);
    // Cut at the character, as a browser's ellipsis does
    expect(layoutText('un deux trois quatre', M, width(7), height(1), measure).lines).toEqual([
      'un deu…',
    ]);
  });

  it('takes less padding where the usual one would cut the text, and the most that shows it', () => {
    // A circle of 24, its text's box 17 units wide: 13 between paddings of 2 for a text of 12…
    const inCircle = (size: number) => layoutText('MR', 10, 24, 24, () => size / 10, SHAPE_ELLIPSE);
    expect(inCircle(12).lines).toEqual(['MR']);
    expect(inCircle(12).padding).toBe(2);
    // …and, for one of 17, the 21 the circle is wide at its line's top and bottom
    expect(inCircle(17).lines).toEqual(['MR']);
    expect(inCircle(17).room).toBeCloseTo(24 * Math.sqrt(1 - (10 / 24) ** 2) - 4);
    expect(inCircle(18).lines).toEqual(['M…']);
    expect(inCircle(18).padding).toBe(12);
    // A word one unit too wide for the usual padding takes the next one
    expect(layoutText('mot', M, 21 + 23, 100, measure).padding).toBe(8);
    expect(layoutText('mot', M, 21 + 24, 100, measure).padding).toBe(12);
    // Cut whatever the padding: as it always was
    const cut = layoutText('quatre', M, 40, 100, measure);
    expect(cut.lines).toEqual(['q…']);
    expect(cut.padding).toBe(12);
    // A text's own "…" is not a cut
    expect(layoutText('Loading…', M, width(8), height(1), measure).padding).toBe(12);
    // A rich text's too
    expect(layoutText('a\n# b', M, 100, 2 * 24 + 30, measure, 0, ALIGN_LEFT, true).lines).toEqual([
      'a',
      'b',
    ]);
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
    // A code past the presets is a size of its own, in units (docs/specs/free-values.md)
    expect(layoutText('a', 9, 400, 400, measure).fontSize).toBe(9);
    expect(layoutText('a', 20, 400, 400, measure).fontSize).toBe(20);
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
    expect(layoutText('un\ndeux\ntrois\nquatre', M, width(12), height(2), measure).lines).toEqual([
      'un',
      'deux…',
    ]);
    expect(layoutText('un\n\ntrois\nquatre', M, width(12), height(2), measure).lines).toEqual([
      'un',
      '…',
    ]);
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
    expect(textHeight('a\n'.repeat(2000), M, width(12), measure)).toBe(MAX_BRICK_SIDE);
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
      layoutText('Service de paiement en ligne, sur reçu', M, w, h, measure, SHAPE_ELLIPSE).lines,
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

describe('alignment and sizes (docs/specs/free-text.md)', () => {
  it('starts each line in the middle, or against the room’s left or right edge', () => {
    const layout = (align: number) => layoutText('ab', M, width(20), height(1), measure, 0, align);

    // The room is 140 wide, centred on 100: from 30 to 170; the line 14 wide
    expect(lineStart(14, 100, layout(ALIGN_CENTER))).toBe(93);
    expect(lineStart(14, 100, layout(ALIGN_LEFT))).toBe(30);
    expect(lineStart(14, 100, layout(ALIGN_RIGHT))).toBe(156);
  });

  it('lays out the eight sizes, from S at 12 units to Display at 96', () => {
    const sizes = [0, 1, 2, 3, 4, 5, 6, 7].map(
      (size) => layoutText('a', size, 2000, 2000, measure).fontSize,
    );

    expect(sizes).toEqual([12, 14, 18, 24, 32, 48, 64, 96]);
    expect(readable(7, 0.04)).toBe(true);
    expect(readable(1, 0.04)).toBe(false);
  });

  it('gives a free text the smaller padding', () => {
    const free = layoutText('ab', M, 100, 28, measure, SHAPE_TEXT, ALIGN_LEFT);

    expect(free.room).toBe(100 - 2 * FREE_TEXT_PADDING);
    expect(free.lines).toEqual(['ab']);
  });
});

describe("a frame's title (docs/specs/frames.md)", () => {
  it('lies above the frame, one line, left-aligned, never wrapped', () => {
    const title = layoutText('Services de paiement', M, 800, 600, measure, SHAPE_FRAME);

    expect(title.lines).toEqual(['Services de paiement']);
    expect(title.align).toBe(ALIGN_LEFT);
    expect(title.room).toBe(800);
    // Its centre half a line and the gap above the frame's top side
    expect(title.offsetY).toBe(-(300 + FRAME_TITLE_GAP + 10));
    expect(titleBox(100, 200, 800, M)).toEqual({
      x: 100,
      y: 200 - FRAME_TITLE_GAP - 20,
      width: 800,
      height: 20,
    });
  });

  it('grows to stay TITLE_MIN_PX high as the zoom shrinks it, at most TITLE_MAX_GROWTH times', () => {
    // M is 14: 14 px at 100 %, drawn as it is
    expect(titleGrowth(M, 1)).toBe(1);
    // 7 px at 50 %: grown to TITLE_MIN_PX
    expect(titleGrowth(M, 0.5) * 14 * 0.5).toBeCloseTo(TITLE_MIN_PX);
    // Very far, no more than TITLE_MAX_GROWTH
    expect(titleGrowth(M, 0.01)).toBe(TITLE_MAX_GROWTH);
    // Its box grown upward from the same bottom, FRAME_TITLE_GAP above the frame
    const grown = titleBox(100, 200, 800, M, 2);
    expect(grown.height).toBe(40);
    expect(grown.y + grown.height).toBe(200 - FRAME_TITLE_GAP);
  });

  it('is cut with an ellipsis at the frame’s width, a line break read as a space', () => {
    // 10 characters of 7 units at M fit in 70
    expect(layoutText('abcdefghijklmno', M, 70, 600, measure, SHAPE_FRAME).lines).toEqual([
      'abcdefghi…',
    ]);
    expect(layoutText('To\ndo', M, 800, 600, measure, SHAPE_FRAME).lines).toEqual(['To do']);
    expect(layoutText('  ', M, 800, 600, measure, SHAPE_FRAME).lines).toEqual([]);
  });

  it('takes any of the eight sizes', () => {
    expect(layoutText('Lanes', 6, 800, 600, measure, SHAPE_FRAME)).toMatchObject({
      fontSize: 64,
      lines: ['Lanes'],
    });
  });
});

describe('fitFreeText (docs/specs/free-text.md)', () => {
  it('is as wide as its longest line, with no wrap, and one line high per line', () => {
    // "Une note libre" is 14 characters, 98 units at M; the padding 4 a side
    const box = fitFreeText('Une note libre\nab', M, 37, false, measure);

    expect(box.width).toBe(Math.ceil(98 + 2 * FREE_TEXT_PADDING + 0.01));
    expect(box.height).toBe(2 * 20 + 2 * FREE_TEXT_PADDING);
  });

  it('shrinks with its text, and keeps one line’s height and a short word’s width empty', () => {
    expect(fitFreeText('', M, 300, false, measure)).toEqual({
      width: Math.ceil(28 + 2 * FREE_TEXT_PADDING + 0.01),
      height: 20 + 2 * FREE_TEXT_PADDING,
    });
  });

  it('keeps a width set by hand, wrapping in it', () => {
    const box = fitFreeText('Une note libre', M, 60, true, measure);

    expect(box.width).toBe(60);
    expect(box.height).toBe(3 * 20 + 2 * FREE_TEXT_PADDING);
  });

  it('goes under the smallest side of a box, never under one line', () => {
    expect(textHeight('a', 0, 100, measure, SHAPE_TEXT)).toBeLessThan(MIN_BRICK_SIDE);
    expect(textHeight('a', 0, 100, measure, SHAPE_TEXT)).toBeGreaterThanOrEqual(MIN_TEXT_SIDE);
  });

  it('is what fitBox gives a free text', () => {
    expect(fitBox('Une note', M, 37, 28, measure, SHAPE_TEXT)).toEqual(
      fitFreeText('Une note', M, 37, false, measure),
    );
  });
});

describe("a figure's text (docs/specs/more-shapes.md)", () => {
  const triangle = packFreeLook({
    radius: 8,
    slant: 0,
    points: 0,
    opacity: 100,
    figure: FIGURE_TRIANGLE,
  });

  it("lays a triangle's text on its base: half its width, its centre a quarter lower", () => {
    const plain = layoutText('Go', M, 200, 120, measure);
    const laid = layoutText('Go', M, 200, 120, measure, 0, undefined, false, triangle);

    expect(laid.offsetY).toBe(30);
    expect(laid.room).toBeCloseTo(plain.room - 100, 6);
  });

  it('grows a box that follows its text twice as tall for a triangle', () => {
    const plain = textHeight('Go', M, 200, measure);
    expect(textHeight('Go', M, 200, measure, 0, false, triangle)).toBeGreaterThan(plain);
  });
});

// docs/specs/typography.md: the family and weight a text is measured in, and its line height
describe('a font and a line height', () => {
  // Inter's characters half the size wide, JetBrains Mono's 0.6, the hand's 0.4, bold 0.1 more
  const faced = (text: string, face = 0): number =>
    Array.from(text).length *
    ((([0.5, 0.5, 0.6, 0.4][face & 3] ?? 0) * 10 + ((face >> 2) & 3 ? 1 : 0)) / 10);
  const SERIF = fontOf(1, 0);
  const MONO = fontOf(2, 0);
  const HAND = fontOf(3, 0);

  it('wraps a text at its font’s widths, and draws it in its face', () => {
    const text = 'un deux trois quatre';
    const lines = (font: number) =>
      layoutText(text, M, width(20), height(4), faced, 0, 0, false, 0, font);

    expect(lines(0).lines).toEqual([text]);
    expect(lines(MONO).lines).toEqual(['un deux trois', 'quatre']);
    expect(lines(MONO).face).toBe(MONO);
    // Caveat has no 600: its 700 draws it
    expect(lines(fontOf(3, 2)).face).toBe(fontOf(3, 3));
  });

  it('takes a line height in percent of the size, the default for 0', () => {
    const lettered = (line: number) =>
      layoutText('a b c d', M, width(1), 200, faced, 0, 0, false, 0, SERIF, line);

    expect(lettered(0).lineHeight).toBe(20);
    expect(lettered(150).lineHeight).toBe(21);
    // 100 %: 14 units a line, so more of them in the same box
    expect(
      layoutText('a\nb\nc\nd\ne', M, 100, height(2), faced, 0, 0, false, 0, 0, 100).lines,
    ).toHaveLength(2);
    expect(
      layoutText('a\nb\nc\nd', M, 100, height(3), faced, 0, 0, false, 0, 0, 100).lines,
    ).toHaveLength(4);
  });

  it('fits a box and a free text to both', () => {
    expect(textHeight('a\nb\nc', M, 100, faced, 0, false, 0, 0, 200)).toBe(
      3 * 28 + 2 * TEXT_PADDING,
    );
    expect(textHeight('a\nb\nc', M, 100, faced)).toBe(3 * 20 + 2 * TEXT_PADDING);
    expect(fitBox('a'.repeat(20), M, 100, 40, faced, 0, false, 0, MONO).width).toBe(
      Math.ceil(20 * 0.6 * 14 + 2 * TEXT_PADDING + 0.01),
    );
    expect(fitFreeText('a'.repeat(10), M, 10, false, faced, false, HAND, 100)).toEqual({
      width: Math.ceil(10 * 0.4 * 14 + 2 * FREE_TEXT_PADDING + 0.01),
      height: 14 + 2 * FREE_TEXT_PADDING,
    });
    expect(layoutLabel('a\nb', M, faced, 120).height).toBeCloseTo(2 * 14 * 1.2);
  });

  it('gives a rich text’s rows their height, its bold in 700 of its family', () => {
    const layout = layoutText(
      '# Titre\n**gras**\n`mono`\n---',
      M,
      300,
      300,
      faced,
      0,
      0,
      true,
      0,
      fontOf(1, 2),
      200,
    );

    expect(layout.rows?.map((row) => row.height)).toEqual([36, 28, 28, 14]);
    expect(layout.rows?.map((row) => row.face)).toEqual([
      fontOf(1, 3),
      fontOf(1, 3),
      fontOf(2, 2),
      0,
    ]);
  });

  it('gives a frame’s title its font, one line with no line height of its own', () => {
    const title = layoutText('Titre', M, 300, 200, faced, SHAPE_FRAME, 0, false, 0, MONO, 200);

    expect(title.face).toBe(MONO);
    expect(title.lineHeight).toBe(20);
    expect(title.offsetY).toBe(layoutText('Titre', M, 300, 200, faced, SHAPE_FRAME).offsetY);
  });
});
