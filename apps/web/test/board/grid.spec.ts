// A small table (docs/specs/one-simple-app.md, items 21 and 22) without a page: its cells pasted and copied, its
// rows and columns changed, where its cells lie and what is drawn of them.
import { SHAPE_GRID } from '@applied/contracts/brick';
import { type Grid, readGrid, writeGrid } from '@applied/contracts/grid';
import {
  filled,
  gridBrick,
  inserted,
  rangeOf,
  readCells,
  removed,
  shifted,
  wide,
  wideAs,
  withCells,
  writeCells,
} from '../../src/board/grid-edits.js';
import { refitted } from '../../src/board/refit.js';
import {
  GLYPH_FLOATS,
  FILLS_INK,
  type GlyphFont,
  LINES_INK,
  writeGlyphs,
} from '../../src/board/text-glyphs.js';
import { layoutText, textHeight } from '../../src/board/text-layout.js';

// Every character half an em wide
const measure = (text: string): number => text.length / 2;

const COSTS = '\u{E00A}200 100;2.1=4\nPart\tPrice\n4 motors\t96 €\nTotal\t654 €';
const read = (text: string): Grid => {
  const grid = readGrid(text);

  if (!grid) {
    throw new Error('no grid');
  }

  return grid;
};
const words = (grid: Grid): string[] =>
  grid.rows.map((row) => row.map(({ text }) => text).join('|'));

describe('what is changed in a small table', () => {
  const grid = read(COSTS);

  it('takes a row and a column more, with the fills of the cells where they were', () => {
    const more = inserted(inserted(grid, 'row', 1), 'column', 1);
    expect(words(more)).toEqual(['Part||Price', '||', '4 motors||96 €', 'Total||654 €']);
    expect(more.rows[3]?.[2]?.fill).toBe(4);
    expect(read(writeGrid(more))).toEqual(more);
    expect(words(grid)).toEqual(['Part|Price', '4 motors|96 €', 'Total|654 €']);
  });

  it('loses rows and columns but the last, and moves them', () => {
    expect(words(removed(grid, 'row', 0, 1))).toEqual(['Total|654 €']);
    expect(removed(grid, 'row', 0, 2)).toBe(grid);
    expect(words(removed(grid, 'column', 0, 0))).toEqual(['Price', '96 €', '654 €']);
    expect(words(shifted(grid, 'row', 2, 1))).toEqual([
      'Part|Price',
      'Total|654 €',
      '4 motors|96 €',
    ]);
    expect(shifted(grid, 'column', 0, 1).columns.map(({ width }) => width)).toEqual([100, 200]);
    expect(shifted(grid, 'column', 0, -1)).toBe(grid);
  });

  it('holds 500 rows and 50 columns at most', () => {
    const rows = Array.from({ length: 600 }, () => ['x']);
    const tall = filled(grid, { row: 0, column: 0 }, rows);
    expect(tall.rows).toHaveLength(500);
    expect(inserted(tall, 'row', 0)).toBe(tall);
    const across = filled(grid, { row: 0, column: 1 }, [Array.from({ length: 60 }, () => 'y')]);
    expect(across.columns).toHaveLength(50);
    expect(readGrid(writeGrid(across))).toEqual(across);
  });

  it('reads the cells of a spreadsheet and gives them back', () => {
    expect(readCells('a\tb\r\nc\td\r\n')).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(readCells('"two\nlines"\t"a ""word"""\t5" wide\n\tx')).toEqual([
      ['two lines', 'a "word"', '5" wide'],
      ['', 'x'],
    ]);
    const all = rangeOf({ row: 2, column: 1 }, { row: 0, column: 0 });
    expect(writeCells(grid, all)).toBe('Part\tPrice\n4 motors\t96 €\nTotal\t654 €');
    expect(readCells(writeCells(grid, all))).toEqual(
      grid.rows.map((row) => row.map(({ text }) => text)),
    );
    const quoted = withCells(grid, rangeOf({ row: 0, column: 0 }, { row: 0, column: 0 }), () => ({
      text: '"a" b',
    }));
    expect(readCells(writeCells(quoted, all))[0]?.[0]).toBe('"a" b');
  });

  it('grows where cells are pasted past its edge, its fills kept', () => {
    const more = filled(grid, { row: 2, column: 1 }, [
      ['1', '2'],
      ['3', '4'],
    ]);
    expect(words(more)).toEqual(['Part|Price|', '4 motors|96 €|', 'Total|1|2', '|3|4']);
    expect(more.rows[2]?.[1]).toEqual({ text: '1', fill: 4 });
    expect(wide(more)).toBe(440);
  });

  it('takes its columns as they are drawn once its brick was made wider', () => {
    expect(wideAs(grid, 600).columns.map(({ width }) => width)).toEqual([400, 200]);
  });

  it('makes a brick of 3 by 3, or of the cells pasted', () => {
    expect(gridBrick()).toMatchObject({ shape: SHAPE_GRID, width: 420, strokeColor: 1 });
    expect(words(read(gridBrick().text))).toEqual(['||', '||', '||']);
    expect(words(read(gridBrick([['a', 'b'], ['c']]).text))).toEqual(['a|b', 'c|']);
  });
});

describe('a small table drawn', () => {
  const laid = (text: string, width: number, height: number): ReturnType<typeof layoutText> =>
    layoutText(text, 1, width, height, measure, SHAPE_GRID, 0);

  it('is as tall as its rows, a cell wrapped in its column', () => {
    expect(textHeight(COSTS, 1, 300, measure, SHAPE_GRID)).toBe(105);
    expect(textHeight(COSTS, 1, 90, measure, SHAPE_GRID)).toBe(145);
    const brick = gridBrick();
    expect(refitted(brick, brick, measure)).toEqual({ height: 105 });
    // The font not there yet: nothing written, the same height
    expect(refitted(brick, brick, undefined)).toEqual({ height: 105 });
  });

  it('puts its words in their cells, numbers at the right of theirs', () => {
    const { rows = [], rects: within } = laid(COSTS, 300, 105);
    const rects = within?.(1.5) ?? [];
    const [head, body] = rows;
    expect(head?.marks?.map(({ text, x }) => [text, x])).toEqual([
      ['Part', 12],
      // At the right too: its column holds numbers under it
      ['Price', 300 - 12 - 35],
    ]);
    expect(body?.marks?.map(({ text, x, y }) => [text, x, y])).toEqual([
      ['4 motors', 12, 52.5],
      ['96 €', 300 - 12 - 28, 52.5],
      ['Total', 12, 87.5],
      ['654 €', 300 - 12 - 35, 87.5],
    ]);
    // A line between its columns and two between its rows
    expect(rects.filter(({ line }) => line)).toEqual([
      { x: 49.5, y: -51.5, width: 1, height: 103, paint: 0, line: true },
      { x: -149, y: -18, width: 298, height: 1, paint: 0, line: true },
      { x: -149, y: 17, width: 298, height: 1, paint: 0, line: true },
    ]);
    // The head on Grey and the cell filled, within the brick and its round corners
    const fills = rects.filter(({ line }) => !line);
    expect(new Set(fills.map(({ paint }) => paint))).toEqual(new Set([1, 4]));
    expect(Math.min(...fills.map(({ x }) => x))).toBeGreaterThanOrEqual(-149);
    expect(fills[0]?.x).toBeGreaterThan(-146);
  });

  it('keeps its fills and its lines within a thick border, a table narrower than it bare', () => {
    const { rects } = laid(COSTS, 300, 105);
    const [left, top] = [-150 + 11.5, -52.5 + 11.5];

    for (const { x, y, width, height } of rects?.(12) ?? []) {
      expect(x).toBeGreaterThanOrEqual(left);
      expect(y).toBeGreaterThanOrEqual(top);
      expect(x + width).toBeLessThanOrEqual(-left);
      expect(y + height).toBeLessThanOrEqual(-top);
    }

    const narrow = laid(COSTS, 20, 105).rects?.(12) ?? [];
    expect(narrow.filter(({ line }) => !line)).toEqual([]);
  });

  it('writes its fills and its lines before its words, each in its colour', () => {
    const quad = { x: 0, y: 0, width: 1, height: 1, u0: 0, v0: 0, u1: 0.5, v1: 1 };
    const font: GlyphFont = {
      capHeight: 0.6,
      glyphOf: () => ({ ...quad, advance: 0.5 }),
      solid: quad,
    };
    const layout = laid(COSTS, 300, 105);
    const rects = layout.rects?.(0) ?? [];
    const count = rects.length;
    const out: number[] = [];
    expect(writeGlyphs(out, layout, 0, 0, 0, font, 0, 0, undefined, 0, 7)).toBeGreaterThan(count);
    // The colour is what u0 carries over its first unit
    const inks = Array.from({ length: count }, (_, i) =>
      Math.floor((out[i * GLYPH_FLOATS + 4] ?? 0) / 2),
    );
    expect(
      inks.every(
        (ink, i) => ink === (rects[i]?.line ? LINES_INK + 7 : FILLS_INK + (rects[i]?.paint ?? 0)),
      ),
    ).toBe(true);
  });
});
