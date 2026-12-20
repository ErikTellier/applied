// Where a box's title is drawn (docs/specs/page-cards-names.md, item 9): the point of a double click is
// on the title or on the value, whatever the text's place in its box, the title's lines and the box's turn.
import type { BrickFields } from '@applied/contracts/change';
import { describe, expect, it } from 'vitest';
import { withTitle } from '../../src/board/box-titles.js';
import { titleHolds } from '../../src/board/title-place.js';

// Every character is half its size wide
const measure = (text: string): number => text.length / 2;

const box = (title: string, changes: Partial<BrickFields> = {}): BrickFields => ({
  locked: false,
  image: '',
  x: 0,
  y: 0,
  width: 200,
  height: 200,
  fill: 0,
  border: 0,
  dashed: false,
  text: withTitle({ text: '12 m' }, title),
  rich: true,
  textSize: 1,
  align: 0,
  shape: 0,
  handSized: true,
  color: 0,
  points: '',
  order: 1,
  groups: [],
  angle: 0,
  ...changes,
});

// The heights at which the title is met, down the middle of the box
const titleEnd = (fields: BrickFields): number => {
  let y = 0;

  while (y < 200 && titleHolds(fields, { x: 100, y }, measure)) {
    y += 1;
  }

  return y;
};

describe('titleHolds', () => {
  it('meets the title over the value in the middle of a box', () => {
    const end = titleEnd(box('Span'));
    expect(end).toBeGreaterThan(80);
    expect(end).toBeLessThanOrEqual(102);
  });

  it('follows a text set at the top or at the bottom of its box', () => {
    expect(titleEnd(box('Span', { styleMore: 'valign:top' }))).toBeLessThan(50);
    expect(titleEnd(box('Span', { styleMore: 'valign:bottom' }))).toBeGreaterThan(140);
  });

  it('holds a title on two lines whole', () => {
    const long = box('The span of the whole wing from tip to tip');
    expect(titleEnd(long)).toBeGreaterThan(titleEnd(box('Span')));
  });

  it('turns with the box', () => {
    const turned = box('Span', { angle: 0.5 });
    expect(titleHolds(turned, { x: 100, y: 190 }, measure)).toBe(true);
    expect(titleHolds(turned, { x: 100, y: 10 }, measure)).toBe(false);
  });

  it('never meets a title a box does not have', () => {
    expect(titleHolds(box('', { text: '12 m' }), { x: 100, y: 10 }, measure)).toBe(false);
  });
});
