// Page cards drawn as tiles (docs/specs/page-cards-names.md): a tile's colours from its fill (a
// white one in Grey), its name kept at a readable size as the card gets small on the screen, the rest
// left out one part after the other, what a page holds in words, a page's name fitted to two lines with "…", and the dragged page named in the drag's
// types so the board can draw its card under the pointer.
import { BRICK_COLORS, BRICK_FILLS } from '@applied/contracts/brick';
import { describe, expect, it } from 'vitest';
import {
  fitName,
  TILE_ICON,
  TILE_PAD,
  TILE_NAME_SIZE,
  tileColours,
  tileLayout,
  tileStep,
  typeLine,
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

// So many lines, or fewer when so many are not let
const words =
  (count: number) =>
  (_room: number, lines: number): string[] =>
    Array.from({ length: Math.min(count, lines) }, () => 'word');

describe('tileLayout', () => {
  it('lays the name at the top left, the icon and the type at the bottom left', () => {
    const { name, icon, type } = tileLayout(320, 200, 1);

    expect(name).toMatchObject({ x: TILE_PAD, y: TILE_PAD, size: TILE_NAME_SIZE, least: false });
    expect(name?.width).toBe(320 - 2 * TILE_PAD);
    expect(icon).toEqual({ x: TILE_PAD, y: 200 - TILE_PAD - TILE_ICON, size: TILE_ICON });
    expect(type?.x).toBeGreaterThan(TILE_PAD + TILE_ICON);
  });

  it('shrinks all in a small card, seen from near', () => {
    // Half as wide as the room the parts were laid out for (156): all at half their size
    expect(tileLayout(78, 400, 4).icon?.size).toBeCloseTo(TILE_ICON / 2);
  });

  it('keeps the name readable at every zoom, or leaves it out on a tiny card', () => {
    for (let scale = 1; scale > 0.02; scale *= 0.93) {
      for (const [width, height] of [
        [320, 200],
        [290, 116],
        [250, 60],
      ] as const) {
        const { name, icon } = tileLayout(width, height, scale, words(2));
        const pixels = { width: width * scale, height: height * scale };

        if (pixels.width < 40 || pixels.height < 14) {
          expect(name).toBeUndefined();
          continue;
        }

        expect((name?.size ?? 0) * scale).toBeGreaterThanOrEqual(10 - 1e-9);
        // Inside the card, and over its icon
        const bottom =
          ((name?.y ?? 0) + 1.2 * (name?.size ?? 0) * (name?.lines.length ?? 0)) * scale;
        expect(name?.y).toBeGreaterThanOrEqual(0);
        expect(bottom).toBeLessThanOrEqual((icon ? icon.y * scale : pixels.height) + 1e-6);
      }
    }
  });

  it('leaves out the line at the bottom, then the icon, then all but the colour', () => {
    const half = tileLayout(320, 200, 0.5, words(1));
    expect(half.type).toBeUndefined();
    expect(half.icon).toBeDefined();
    expect(tileLayout(320, 200, 0.25, words(2)).icon).toBeUndefined();
    expect(tileLayout(320, 200, 0.25, words(2)).name?.lines).toHaveLength(2);
    expect(tileLayout(320, 200, 0.1).name).toBeUndefined();
  });
});

describe('tileStep', () => {
  it('is the last step at or under the zoom, so a tile is seldom laid out again', () => {
    expect(tileStep(1)).toBe(1);
    expect(tileStep(0.5)).toBe(0.5);
    expect(tileStep(0.99)).toBe(tileStep(0.93));
    expect(tileStep(0.41)).toBeLessThanOrEqual(0.41);
    expect(tileStep(0.41) * 2 ** (1 / 8)).toBeGreaterThan(0.41);
  });
});

describe('typeLine', () => {
  it('says what a page holds, in its own words', () => {
    expect(typeLine('whiteboard', 1_212)).toBe('Whiteboard · 1,212 objects');
    expect(typeLine('whiteboard', 1)).toBe('Whiteboard · 1 object');
    expect(typeLine('variables', 24)).toBe('Variables · 24 values');
    expect(typeLine('variables', 0)).toBe('Variables');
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
