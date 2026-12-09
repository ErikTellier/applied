// The generator of test boards (docs/specs/brick.md, Baked assets): deterministic, within the
// sizes and the area, every fill, border and text size drawn, texts of 1 to 4 words of the list;
// the bench's arrows (docs/specs/arrows.md, Seed), between neighbours, facing sides' middles.
import { ARROW_THICK, HEAD_END, SIDE_E, SIDE_N, SIDE_S, SIDE_W } from '@applied/contracts/arrow';
import { BORDER_WIDTHS, BRICK_FILLS, TEXT_SIZES } from '@applied/contracts/brick';
import {
  boardSide,
  generateArrows,
  generateBricks,
  MAX_HEIGHT,
  MAX_WIDTH,
  MIN_HEIGHT,
  MIN_WIDTH,
  WORDS,
} from '../../src/board/board.seed.js';

describe('generateBricks', () => {
  it('gives the same bricks for the same count and seed', () => {
    expect(generateBricks(1_000, 5)).toEqual(generateBricks(1_000, 5));
  });

  it('gives other bricks for another seed', () => {
    expect(generateBricks(1_000, 5).x).not.toEqual(generateBricks(1_000, 6).x);
  });

  it('keeps every brick within its sizes and the area', () => {
    const bricks = generateBricks(10_000, 9);
    const side = boardSide(10_000);

    for (let i = 0; i < 10_000; i++) {
      expect(bricks.width[i]).toBeGreaterThanOrEqual(MIN_WIDTH);
      expect(bricks.width[i]).toBeLessThanOrEqual(MAX_WIDTH);
      expect(bricks.height[i]).toBeGreaterThanOrEqual(MIN_HEIGHT);
      expect(bricks.height[i]).toBeLessThanOrEqual(MAX_HEIGHT);
      expect(bricks.x[i]).toBeGreaterThanOrEqual(0);
      expect(bricks.x[i]).toBeLessThanOrEqual(side);
      expect(bricks.y[i]).toBeGreaterThanOrEqual(0);
      expect(bricks.y[i]).toBeLessThanOrEqual(side);
    }
  });

  it('keeps the density: one brick every 240 × 240 units', () => {
    expect(boardSide(10_000)).toBeCloseTo(24_000);
    expect(boardSide(40_000)).toBeCloseTo(2 * boardSide(10_000));
  });

  it('draws every fill, border, dash and text size on a large board', () => {
    const bricks = generateBricks(10_000, 2);

    expect(new Set(bricks.fill).size).toBe(BRICK_FILLS.length);
    expect(new Set(bricks.border).size).toBe(BORDER_WIDTHS.length);
    expect(new Set(bricks.dashed)).toEqual(new Set([0, 1]));
    expect(new Set(bricks.textSize).size).toBe(TEXT_SIZES.length);
  });

  it('writes texts of 1 to 4 words of the list, the first letter capital', () => {
    const words = new Set(WORDS);
    const counts = new Set<number>();

    for (const text of generateBricks(1_000, 3).text) {
      const parts = text.split(' ');
      counts.add(parts.length);
      expect(parts.every((word, i) => words.has(i === 0 ? word.toLowerCase() : word))).toBe(true);
      expect(text[0]).toBe(text[0]?.toUpperCase());
    }

    expect([...counts].sort()).toEqual([1, 2, 3, 4]);
    expect(words.size).toBe(200);
  });

  it('gives an empty board for a count of 0', () => {
    expect(generateBricks(0, 1).x).toHaveLength(0);
  });
});

describe('generateArrows', () => {
  const bricks = generateBricks(20_000, 1);
  const arrows = generateArrows(bricks, 2_000, 1);

  it('gives the same arrows for the same bricks, count and seed, and leaves the bricks as they are', () => {
    expect(generateArrows(bricks, 2_000, 1)).toEqual(arrows);
    expect(generateBricks(20_000, 1)).toEqual(bricks);
    expect(arrows).toHaveLength(2_000);
  });

  it('joins two bricks nearby, from the middle of the side facing the other to its facing side', () => {
    const facing: Record<number, number> = {
      [SIDE_E]: SIDE_W,
      [SIDE_W]: SIDE_E,
      [SIDE_N]: SIDE_S,
      [SIDE_S]: SIDE_N,
    };

    for (const { start, end } of arrows) {
      const a = (start.brick ?? 0) - 1;
      const b = (end.brick ?? 0) - 1;
      expect(a).not.toBe(b);
      expect(end.side).toBe(facing[start.side]);
      expect([start.at, end.at]).toEqual([0.5, 0.5]);
      expect(
        Math.hypot(
          (bricks.x[a] ?? 0) - (bricks.x[b] ?? 0),
          (bricks.y[a] ?? 0) - (bricks.y[b] ?? 0),
        ),
      ).toBeLessThan(3 * 1.5 * 240);

      if (start.side === SIDE_E) {
        expect(start.x).toBeCloseTo((bricks.x[a] ?? 0) + (bricks.width[a] ?? 0));
        expect(start.y).toBeCloseTo((bricks.y[a] ?? 0) + (bricks.height[a] ?? 0) / 2);
      }
    }
  });

  it('puts a head at every end, some arrows thick, some dashed', () => {
    expect(arrows.every(({ heads }) => heads === HEAD_END)).toBe(true);
    expect(arrows.some(({ width }) => width === ARROW_THICK)).toBe(true);
    expect(arrows.some(({ dashed }) => dashed)).toBe(true);
  });

  it('gives none for a board of fewer than two bricks', () => {
    expect(generateArrows(generateBricks(1, 1), 10, 1)).toEqual([]);
  });
});
