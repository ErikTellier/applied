// The generator of test boards: deterministic, within the sizes and the area, colours from the
// palette.
import { boardSide, generateSquares, MAX_SIZE, MIN_SIZE } from '../../src/board/board.seed.js';

describe('generateSquares', () => {
  it('gives the same squares for the same count and seed', () => {
    expect(generateSquares(1_000, 5)).toEqual(generateSquares(1_000, 5));
  });

  it('gives other squares for another seed', () => {
    expect(generateSquares(1_000, 5).x).not.toEqual(generateSquares(1_000, 6).x);
  });

  it('keeps every square within its sizes and the area', () => {
    const squares = generateSquares(10_000, 9);
    const side = boardSide(10_000);

    for (let i = 0; i < 10_000; i++) {
      expect(squares.size[i]).toBeGreaterThanOrEqual(MIN_SIZE);
      expect(squares.size[i]).toBeLessThanOrEqual(MAX_SIZE);
      expect(squares.x[i]).toBeGreaterThanOrEqual(0);
      expect(squares.x[i]).toBeLessThanOrEqual(side);
      expect(squares.y[i]).toBeGreaterThanOrEqual(0);
      expect(squares.y[i]).toBeLessThanOrEqual(side);
    }
  });

  it('keeps the density: four times the squares, twice the side', () => {
    expect(boardSide(40_000)).toBeCloseTo(2 * boardSide(10_000));
  });

  it('draws the colours from the palette, all of them on a large board', () => {
    const colors = new Set(generateSquares(10_000, 2).color);

    expect(colors.size).toBe(8);
    expect([...colors].every((color) => color <= 0xffffff)).toBe(true);
  });

  it('gives an empty board for a count of 0', () => {
    expect(generateSquares(0, 1).x).toHaveLength(0);
  });
});
