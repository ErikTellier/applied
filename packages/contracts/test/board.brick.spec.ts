// The brick's columns (docs/specs/brick.md, Key functionality 1): allocated empty, of the count
// asked; and the insides' regions (docs/specs/insides.md): each inside's origin, and the inside a
// point lies in.
import {
  allocateBricks,
  INSIDE_COLUMNS,
  INSIDE_ORIGIN,
  INSIDE_PAD,
  INSIDE_SIDE,
  insideAt,
  insideOrigin,
  MAX_DEFINITION_LENGTH,
  MAX_INSIDE_ID,
  MAX_TEXT_LENGTH,
  maxTextLength,
} from '../src/board.brick.js';

describe('allocateBricks', () => {
  it('gives columns of the count asked, every value zero and every text empty', () => {
    const bricks = allocateBricks(3);

    expect(Array.from(bricks.width)).toEqual([0, 0, 0]);
    expect(Array.from(bricks.textSize)).toEqual([0, 0, 0]);
    expect(bricks.text).toEqual(['', '', '']);
    expect(Array.from(bricks.inside)).toEqual([0, 0, 0]);
    expect(Array.from(bricks.insideScale)).toEqual([1, 1, 1]);
  });

  it('refuses a count that is not a non-negative integer', () => {
    expect(() => allocateBricks(-1)).toThrow(/count/);
    expect(() => allocateBricks(1.5)).toThrow(/count/);
  });
});

describe("the insides' regions", () => {
  it('places each inside in its cell of the grid, past its padding', () => {
    expect(insideOrigin(1)).toEqual({
      x: INSIDE_ORIGIN + INSIDE_PAD,
      y: INSIDE_ORIGIN + INSIDE_PAD,
    });
    expect(insideOrigin(2)).toEqual({
      x: INSIDE_ORIGIN + INSIDE_SIDE + INSIDE_PAD,
      y: INSIDE_ORIGIN + INSIDE_PAD,
    });
    expect(insideOrigin(INSIDE_COLUMNS + 1)).toEqual({
      x: INSIDE_ORIGIN + INSIDE_PAD,
      y: INSIDE_ORIGIN + INSIDE_SIDE + INSIDE_PAD,
    });
  });

  it('finds the inside a point lies in, 0 on the board', () => {
    for (const id of [1, 2, INSIDE_COLUMNS, INSIDE_COLUMNS + 1, 123_457, MAX_INSIDE_ID]) {
      const { x, y } = insideOrigin(id);
      expect(insideAt(x, y), String(id)).toBe(id);
      expect(insideAt(x - INSIDE_PAD, y - INSIDE_PAD), String(id)).toBe(id);
      expect(insideAt(x + INSIDE_SIDE - INSIDE_PAD - 1, y), String(id)).toBe(id);
    }

    expect(insideAt(0, 0)).toBe(0);
    expect(insideAt(INSIDE_ORIGIN - 1, INSIDE_ORIGIN)).toBe(0);
    expect(insideAt(INSIDE_ORIGIN, -5)).toBe(0);
    expect(insideAt(INSIDE_ORIGIN + INSIDE_COLUMNS * INSIDE_SIDE, INSIDE_ORIGIN)).toBe(0);
  });
});

describe('the texts length (docs/specs/database-editor.md)', () => {
  it('lets a Database definition run longer than a written text', () => {
    expect(maxTextLength('a note')).toBe(MAX_TEXT_LENGTH);
    expect(maxTextLength('{"v":1,"name":"orders"}')).toBe(MAX_DEFINITION_LENGTH);
    expect(maxTextLength('{"name":"orders"}')).toBe(MAX_TEXT_LENGTH);
  });
});
