// Page cards drawn as tiles (docs/specs/page-cards-tile.md): a tile's colours from its fill (a
// white one in Grey), its parts laid out in a card's box and left out once too small on the
// screen, a page's name fitted to two lines with "…", and the dragged page named in the drag's
// types so the board can draw its card under the pointer.
import { BRICK_COLORS, BRICK_FILLS } from '@applied/contracts/brick';
import { describe, expect, it } from 'vitest';
import {
  fitName,
  TILE_ICON,
  TILE_PAD,
  TILE_TYPE_SIZE,
  tileColours,
  tileLayout,
} from '../../src/board/card-tile.js';
import { draggedPage, PAGE_DRAG_TYPE, pageDragType } from '../../src/board/notebook.js';

// A measure where every character is 10 wide
const tens = (text: string): number => text.length * 10;

describe('tileColours', () => {
  it('fills a tile with its fill’s light shade and draws its icon in the colour', () => {
    const colours = tileColours(3);

    expect(colours.fill).toBe(BRICK_FILLS[3]);
    expect(colours.icon).toBe(BRICK_COLORS[3]);
    expect(colours.border).not.toBe(colours.fill);
  });

  it('draws a white tile in Grey', () => {
    const white = tileColours(0);

    expect(white.fill).toBe(BRICK_FILLS[0]);
    expect(white.icon).not.toBe(BRICK_COLORS[0]);
    expect(tileColours(99)).toEqual(white);
  });
});

describe('tileLayout', () => {
  it('lays the icon at the top left and the word at the bottom left of a card', () => {
    const layout = tileLayout(320, 200, 1);

    expect(layout.icon).toEqual({ x: TILE_PAD, y: TILE_PAD, size: TILE_ICON });
    expect(layout.type?.x).toBe(TILE_PAD);
    expect((layout.type?.y ?? 0) + TILE_TYPE_SIZE * 1.25).toBeCloseTo(200 - TILE_PAD);
    expect(layout.name?.lines).toBe(2);
    expect(layout.name?.width).toBe(320 - 2 * TILE_PAD);
    expect(layout.name?.y ?? 0).toBeLessThan(layout.type?.y ?? 0);
  });

  it('keeps one line for the name in a low card, and shrinks all in a small one', () => {
    expect(tileLayout(320, 110, 1).name?.lines).toBe(1);
    // Half as wide as the room the parts were laid out for (156): all at half their size
    expect(tileLayout(78, 400, 1).icon?.size).toBeCloseTo(TILE_ICON / 2);
  });

  it('leaves the word out, then the name, then the icon, as the card gets small on the screen', () => {
    const half = tileLayout(320, 200, 0.45);
    const far = tileLayout(320, 200, 0.3);

    expect(half.name).toBeDefined();
    expect(half.type).toBeUndefined();
    expect(far.icon).toBeDefined();
    expect(far.name).toBeUndefined();
    expect(tileLayout(320, 200, 0.2).icon).toBeUndefined();
  });
});

describe('fitName', () => {
  it('keeps a name that fits on one line', () => {
    expect(fitName('Plans', 100, 2, tens)).toEqual(['Plans']);
  });

  it('breaks a name between words, and cuts the last line with "…"', () => {
    expect(fitName('one two three', 70, 2, tens)).toEqual(['one two', 'three']);
    expect(fitName('one two three four five', 70, 2, tens)).toEqual(['one two', 'three…']);
  });

  it('cuts a word wider than the room', () => {
    expect(fitName('Architecture', 50, 1, tens)).toEqual(['Arch…']);
  });
});

describe('pageDragType', () => {
  it('names the dragged page among the drag’s types, and nothing for another drag', () => {
    expect(draggedPage(['text/plain', PAGE_DRAG_TYPE, pageDragType(42)])).toBe(42);
    expect(draggedPage(['text/plain', PAGE_DRAG_TYPE])).toBeUndefined();
    expect(draggedPage(['Files'])).toBeUndefined();
  });
});
