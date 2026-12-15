// The board's own colours in the page's palette (docs/specs/free-values.md): given by the board's
// description, and by this page as the server numbers them, whichever comes first.
import { describe, expect, it } from 'vitest';
import { BoardPaints, COLOR_ROW } from '../../src/board/palette-glsl.js';

const BLACK = 0x000000ff;
const BRAND = 0x3366d6ff;
const SOFT = 0x11182726;

describe('BoardPaints', () => {
  it('keeps a colour just numbered when a description read before it comes', () => {
    const paints = new BoardPaints();
    paints.setOwn([[8, BRAND]]);
    paints.add(9, SOFT);
    paints.setOwn([[8, BRAND]]);

    expect(paints.rgba(COLOR_ROW, 9)).toBe(SOFT);
    expect(paints.idOf(SOFT)).toBe(9);
  });

  it("follows the description's colours once it holds that one", () => {
    const paints = new BoardPaints();
    paints.add(9, SOFT);
    paints.setOwn([
      [8, BRAND],
      [9, SOFT],
    ]);
    expect(paints.colours()).toEqual([
      [8, BRAND],
      [9, SOFT],
    ]);

    paints.setOwn([[8, BRAND]]);
    expect(paints.rgba(COLOR_ROW, 9)).toBe(BLACK);
  });
});
