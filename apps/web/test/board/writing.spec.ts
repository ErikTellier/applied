// Writing first (src/board/writing.ts; docs/specs/one-simple-app.md, items 9 to 12): what a line is on each
// kind of page, the lines of a list pasted, the brick made of a line, and the place found for it.
import { SHAPE_NOTE, SHAPE_RECTANGLE, SHAPE_TEXT } from '@applied/contracts/brick';
import type { Rect } from '../../src/board/rect.js';
import type { Measure } from '../../src/board/text-layout.js';
import { guessed, pastedLines, placeFor, writtenBrick, type Box } from '../../src/board/writing.js';

const measure: Measure = (text) => text.length * 0.5;

const among =
  (boxes: readonly Box[]) =>
  (rect: Rect): Box[] =>
    boxes.filter(
      ({ x, y, width, height }) =>
        x <= rect.maxX && x + width >= rect.minX && y <= rect.maxY && y + height >= rect.minY,
    );

describe('what a line becomes', () => {
  it.each([
    ['Customer portal', 'box'],
    ['Who pays the refunds?', 'note'],
    ['VAT = 20 %', 'value'],
    ['Area = 12 * 3', 'value'],
    ['a => b', 'box'],
    ['a == b', 'box'],
    ['a <= b', 'box'],
    ['https://applied.test/?a=b', 'box'],
    ['Motor =', 'box'],
  ])('%s: a %s on a whiteboard', (text, kind) => {
    expect(guessed(text, 'whiteboard')).toBe(kind);
  });

  it('is a table on a database page, a question still a note', () => {
    expect(guessed('customers', 'database')).toBe('table');
    expect(guessed('VAT = 20 %', 'database')).toBe('table');
    expect(guessed('Why two addresses?', 'database')).toBe('note');
  });

  it('is what it follows when a few words tell nothing', () => {
    expect(guessed('Payments', 'whiteboard', 'text')).toBe('text');
    expect(guessed('Payments?', 'whiteboard', 'text')).toBe('note');
  });
});

describe('several lines pasted', () => {
  it('are an object each, a list without its marks', () => {
    expect(pastedLines('- Orders\r\n\n* Payments\n1. Stock\n2) Mail\n• Tax')).toEqual([
      'Orders',
      'Payments',
      'Stock',
      'Mail',
      'Tax',
    ]);
    expect(pastedLines('-5 °C\n3.5 mm')).toEqual(['-5 °C', '3.5 mm']);
  });

  it('stay one text for a line, a sentence, or cells', () => {
    expect(pastedLines('Orders\n')).toBeUndefined();
    expect(pastedLines(`Orders\n${'a'.repeat(80)}`)).toBeUndefined();
    expect(pastedLines(`Orders\n${'a'.repeat(79)}`)).toHaveLength(2);
    expect(pastedLines('a\tb\nc\td')).toBeUndefined();
    expect(pastedLines('a\n'.repeat(1001))).toBeUndefined();
  });
});

describe('the brick of a line', () => {
  it('is of its kind, a value with its name for title', () => {
    expect(writtenBrick('box', 'Orders', undefined, measure).shape).toBe(SHAPE_RECTANGLE);
    expect(writtenBrick('note', 'Why?', undefined, measure).shape).toBe(SHAPE_NOTE);
    expect(writtenBrick('text', 'Orders', undefined, measure).shape).toBe(SHAPE_TEXT);
    const value = writtenBrick('value', 'VAT = 20 %', undefined, measure);
    expect(value.rich).toBe(true);
    expect(value.text).toContain('VAT');
    expect(value.text).toContain('20 %');
    // A formula is read by the blocks once made
    expect(writtenBrick('value', 'Area = 12 * 3', undefined, measure).rich).toBeUndefined();
  });

  it('takes the look of the one it follows, neither its text nor its lock', () => {
    const look = {
      ...writtenBrick('box', 'Shop', undefined, measure),
      fill: 3,
      locked: true,
    };
    expect(writtenBrick('box', 'Orders', look, measure)).toMatchObject({
      fill: 3,
      locked: false,
      text: 'Orders',
    });
    expect(writtenBrick('note', 'Why?', look, measure).fill).not.toBe(3);
  });

  it('grows to hold its text', () => {
    const small = writtenBrick('box', 'Orders', undefined, measure);
    const large = writtenBrick('box', 'Orders and payments '.repeat(20), undefined, measure);
    expect(large.height).toBeGreaterThan(small.height);
  });
});

describe('the place of a line', () => {
  const size = { width: 176, height: 72 };
  const box = { x: 0, y: 0, ...size };

  it('is around the click, on the right or below what it follows', () => {
    expect(placeFor({ way: 'here', x: 100, y: 100 }, size, false, among([]))).toEqual({
      x: 12,
      y: 64,
    });
    expect(placeFor({ way: 'right', box }, size, false, among([box]))).toEqual({ x: 256, y: 0 });
    expect(placeFor({ way: 'below', box }, size, false, among([box]))).toEqual({ x: 0, y: 112 });
    expect(placeFor({ way: 'right', box }, { width: 9, height: 200 }, true, among([]))).toEqual({
      x: 256,
      y: 0,
    });
  });

  it('is never on another object', () => {
    const taken = [box, { x: 256, y: 0, ...size }, { x: 256, y: 84, ...size }];
    const at = placeFor({ way: 'right', box }, size, false, among(taken));
    expect(at).toEqual({ x: 256, y: 168 });

    // Beside a click near one, the shortest way out
    const near = placeFor({ way: 'here', x: 230, y: 36 }, size, false, among([box]));
    expect(near).toEqual({ x: 188, y: 0 });
  });
});
