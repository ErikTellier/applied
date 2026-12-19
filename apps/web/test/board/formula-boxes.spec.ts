// What a formula reads on a whiteboard (docs/specs/formulas-for-people.md, step 2): the pieces that stand for
// values without a name, the boxes whose text is a number, their titles, the nearest box to an arrow key, and
// the ends of a value's slider.
import { apart, typedInput } from '../../src/board/line-cells.js';
import { describe, expect, it } from 'vitest';
import { withLocal, withPoints } from '../../src/api/typed-numbers.js';
import { nearestBox } from '../../src/board/block-pointing.js';
import { withTitle } from '../../src/board/box-titles.js';
import { boxContent, numberIn } from '../../src/board/box-values.js';
import { asSeen, masked, pieceOf, piecesIn } from '../../src/board/formula-pieces.js';
import { sliderEnds, steady } from '../../src/board/slider-ends.js';

describe('formula pieces', () => {
  it('say which line or box they stand for, and show only what it is worth', () => {
    const text = `= ${pieceOf('line', 190, '12')} * ${pieceOf('brick', 1_234_567, '3,5 kg')}`;

    expect(asSeen(text)).toBe('= 12 * 3,5 kg');
    expect(piecesIn(text).map(({ kind, id, shown }) => [kind, id, shown])).toEqual([
      ['line', 190, '12'],
      ['brick', 1_234_567, '3,5 kg'],
    ]);
  });

  it('keep the same length whatever they stand for, and while masked', () => {
    const one = pieceOf('line', 1, '12');
    expect(pieceOf('brick', 4 ** 15, '12')).toHaveLength(one.length);
    expect(masked(`=${one}+1`)).toHaveLength(one.length + 3);
  });

  // JavaScript counts some signs no one sees as spaces: trimmed, the piece would be lost
  it('are not cut by a trim', () => {
    for (const piece of [pieceOf('line', 5, '1'), pieceOf('brick', 5, '1')]) {
      expect(piece.trim()).toBe(piece);
      expect(/\s/u.test(piece)).toBe(false);
    }
  });
});

describe('numberIn', () => {
  it.each([
    ['12', '', '12'],
    ['1 200', '', '1 200'],
    ['3,5', '', '3,5'],
    ['-0.5 N·m', '', '-0.5 N·m'],
    ['Width = 12', 'Width', '12'],
    ['  12 kg ', '', '12 kg'],
  ])('reads %s', (text, title, value) => {
    expect(numberIn({ text })).toEqual({ title, value });
  });

  it.each(['', 'Width', '12 boxes', '2026-12-19', 'Step 3', '12\n13', 'a = b', '12 * 3'])(
    'leaves %j a text',
    (text) => {
      expect(numberIn({ text })).toBeUndefined();
    },
  );
});

describe('withTitle', () => {
  it('puts a title over a content, changes it, and takes it off', () => {
    const titled = withTitle({ text: '12' }, 'Width');
    expect(boxContent({ text: titled, rich: true })).toEqual({ title: 'Width', content: '12' });
    expect(numberIn({ text: titled, rich: true })).toEqual({ title: 'Width', value: '12' });

    const other = withTitle({ text: titled, rich: true }, 'Length');
    expect(boxContent({ text: other, rich: true })).toEqual({ title: 'Length', content: '12' });

    const none = withTitle({ text: other, rich: true }, '');
    expect(boxContent({ text: none, rich: true })).toEqual({ title: '', content: '12' });
  });
});

describe('nearestBox', () => {
  const box = (x: number, y: number) => ({ x, y, width: 10, height: 10 });

  it('goes to the nearest that way, one straight ahead first', () => {
    const boxes = [box(100, 0), box(40, 60), box(-50, 0), box(0, 30)];
    expect(nearestBox(box(0, 0), boxes, 'right')).toBe(0);
    expect(nearestBox(box(0, 0), boxes, 'left')).toBe(2);
    expect(nearestBox(box(0, 0), boxes, 'down')).toBe(3);
    expect(nearestBox(box(0, 0), boxes, 'up')).toBeUndefined();
  });
});

describe('a value and its unit', () => {
  it('are taken apart and put together', () => {
    expect(apart('10 nF')).toEqual({ number: '10', unit: 'nF' });
    expect(apart('12')).toEqual({ number: '12', unit: '' });
    expect(apart('= Rf * 2 m')).toEqual({ number: '= Rf * 2 m', unit: '' });

    const line = { id: 1, name: 'C', kind: 'number', ord: 0, unit: 'nF' } as const;
    expect(typedInput(line, '12', 'pF')).toBe('12 pF');
    expect(typedInput(line, '12', '')).toBe('12');
    expect(typedInput(line, '= 2 * 3', 'pF')).toBe('= 2 * 3');
  });
});

describe('withLocal', () => {
  it('writes numbers as the PC does, and back', () => {
    const formula = "= max(2.5; 'gap.small'.x2.5) * 1.25e3";
    const local = withLocal(formula, true);
    expect(local).toBe("= max(2,5; 'gap.small'.x2.5) * 1,25e3");
    expect(withPoints(local, true)).toBe(formula);
    expect(withLocal(formula, false)).toBe(formula);
  });
});

describe('sliderEnds', () => {
  it('goes from 0 to twice the value, by round steps', () => {
    expect(sliderEnds(12)).toEqual({ from: 0, to: 24, step: 1 });
    expect(sliderEnds(1234)).toEqual({ from: 0, to: 2500, step: 20 });
    expect(sliderEnds(0.5)).toEqual({ from: 0, to: 1, step: 0.01 });
    expect(sliderEnds(-3)).toEqual({ from: -6, to: 0, step: 0.05 });
    expect(sliderEnds(0)).toEqual({ from: 0, to: 10, step: 1 });
  });

  it('writes its numbers without the noise of the steps', () => {
    expect(steady(0.1 + 0.2)).toBe('0.3');
  });
});
