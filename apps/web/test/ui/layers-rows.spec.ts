// The layers' lists (docs/specs/layers-and-modes.md, items 20 to 31), without a page: the lines of what is
// unfolded, the arrows gathered, the blocks to read for the lines in view, a list open that moved
// in its own, the way down to a row selected on the board; then where rows dragged go, in the order
// and in a layout.
import { describe, expect, it } from 'vitest';
import { LAYOUT_COLUMN, LAYOUT_GRID, LAYOUT_NONE, LAYOUT_ROW } from '@applied/contracts/layout';
import type { BrickRow, LayerBlock, LayerRow } from '../../src/api/layers.js';
import {
  LAYERS_BLOCK,
  Layers,
  childList,
  listFrame,
  listGroups,
  ordersBetween,
  rowName,
  slotPlaces,
} from '../../src/ui/shell/layers-rows.js';

const row = (id: number, more: Partial<BrickRow> = {}): BrickRow => ({
  id,
  shape: 0,
  order: id,
  box: [0, 0, 10, 10],
  ...more,
});
const frame = (id: number, holds: number): BrickRow => row(id, { shape: 5, holds });
const group = (id: number, holds: number): LayerRow => ({
  group: id,
  lead: 900 + id,
  holds,
  order: id,
  box: [0, 0, 10, 10],
});
const block = (rows: LayerRow[], total = rows.length, from = 0): LayerBlock => ({
  total,
  from,
  rows,
});

// Each line as its name, indented by its depth; "…" for one not read
const lines = (layers: Layers): string[] =>
  Array.from({ length: layers.count }, (_, at) => {
    const line = layers.lineAt(at);
    const name =
      line?.kind === 'arrows'
        ? `arrows ${String(line.count)}`
        : line?.row
          ? rowName(line.row)
          : '…';
    return `${'  '.repeat(line?.depth ?? 0)}${name}`;
  });

describe('the lists of the layers', () => {
  it('names the list a row holds, and reads the name back', () => {
    expect(childList('', frame(12, 3))).toBe('12');
    expect(childList('', row(12))).toBeUndefined();
    expect(childList('', group(5, 2))).toBe('g5');
    expect(childList('g5', group(7, 2))).toBe('g5.7');
    expect(childList('12', group(5, 2))).toBe('12g5');
    expect(listFrame('12g5.7')).toBe(12);
    expect(listFrame('g5')).toBeUndefined();
    expect(listGroups('12g5.7')).toEqual([5, 7]);
    expect(listGroups('12')).toEqual([]);
  });

  it('unfolds a frame and a group in it, and folds what is in them with them', () => {
    const layers = new Layers();
    layers.take('', block([row(1), frame(2, 2), row(3)]));
    expect(lines(layers)).toEqual(['1', '2', '3']);

    layers.unfold('2', '', 1);
    expect(layers.missing(0, layers.count)).toEqual([{ list: '2', from: 0 }]);
    layers.take('2', block([group(8, 2), row(4)]));
    layers.unfold('2g8', '2', 0);
    layers.take('2g8', block([row(5), row(6)]));
    expect(lines(layers)).toEqual(['1', '2', '  g8', '    5', '    6', '  4', '3']);
    expect(layers.lineOf('2g8', 1)).toBe(4);

    layers.fold('2');
    expect(lines(layers)).toEqual(['1', '2', '3']);
    expect(layers.isOpen('2g8')).toBe(false);
    expect(layers.lineOf('2g8', 1)).toBeUndefined();
  });

  it('gathers the arrows in a row, first, and shows one alone by itself', () => {
    const layers = new Layers();
    layers.take('', block([frame(2, 1)]));
    layers.countArrows({ '0': 2, '2': 1 });
    expect(lines(layers)).toEqual(['arrows 2', '2']);

    layers.toggleArrows('');
    layers.take('!', block([{ arrow: 10 }, { arrow: 11 }]));
    layers.unfold('2', '', 0);
    layers.take('2', block([row(3)]));
    layers.take('2!', block([{ arrow: 12 }]));
    expect(lines(layers)).toEqual(['arrows 2', '  a10', '  a11', '2', '  a12', '  3']);

    layers.toggleArrows('');
    expect(lines(layers)).toEqual(['arrows 2', '2', '  a12', '  3']);
  });

  it('asks for the blocks in view alone, on a page of a million', () => {
    const layers = new Layers();
    expect(layers.missing(0, 0)).toEqual([{ list: '', from: 0 }]);
    layers.take('', block([row(1)], 1_000_000));
    expect(layers.count).toBe(1_000_000);
    expect(layers.missing(0, 20)).toEqual([]);
    expect(layers.missing(500_390, 500_410)).toEqual([
      { list: '', from: 500_200 },
      { list: '', from: 500_400 },
    ]);

    // The board changed: what is shown stays, and is asked again
    layers.stale();
    expect(lines(new Layers())).toEqual([]);
    expect(layers.lineAt(0)).toMatchObject({ kind: 'row', row: { id: 1 } });
    expect(layers.missing(0, 20)).toEqual([{ list: '', from: 0 }]);
  });

  it('follows a frame open when the rows before it change, and tells of one that went', () => {
    const layers = new Layers();
    layers.take('', block([row(1), frame(2, 1)]));
    layers.unfold('2', '', 1);
    layers.take('2', block([row(3)]));

    expect(layers.take('', block([row(9), row(1), frame(2, 1)]))).toEqual([]);
    expect(lines(layers)).toEqual(['9', '1', '2', '  3']);

    // Moved elsewhere, or deleted: for the caller to find
    expect(layers.take('', block([row(9), row(1)]))).toEqual(['2']);
    expect(lines(layers)).toEqual(['9', '1']);
  });

  it('reveals a row: what holds it unfolded, its line given', () => {
    const layers = new Layers();
    layers.countArrows({ '0': 3 });
    layers.take('', block([row(1), frame(2, 2)]));
    layers.take('2', block([row(3), row(4)]));
    expect(
      layers.reveal([
        { in: '', index: 1 },
        { in: '2', index: 1 },
      ]),
    ).toBe(4);
    expect(lines(layers)).toEqual(['arrows 3', '1', '2', '  3', '  4']);

    // An arrow of the page: the gathered row unfolded
    expect(layers.reveal([{ in: '', index: 2, arrows: true }])).toBe(3);
    expect(layers.reveal([])).toBeUndefined();
  });

  it('reads a block as the server cuts it', () => {
    expect(LAYERS_BLOCK).toBe(200);
  });
});

describe('where rows dragged go', () => {
  const brick = (key: string, order: number): { key: string; order: number } => ({ key, order });

  it('puts them in the free order between two', () => {
    expect(ordersBetween([brick('m', 50)], [brick('a', 10), brick('b', 12)], { over: 10 })).toEqual(
      [brick('m', 11)],
    );
  });

  it('shifts those in the way, up to the first free order, and no further', () => {
    expect(
      ordersBetween(
        [brick('m', 50), brick('n', 40)],
        [brick('a', 10), brick('b', 11), brick('c', 13), brick('d', 20)],
        { over: 10 },
      ),
    ).toEqual([brick('n', 11), brick('m', 12), brick('b', 13), brick('c', 14)]);
  });

  it('puts them under the last, over everything, and nothing where they are already', () => {
    const around = [brick('a', 10), brick('b', 9)];
    expect(ordersBetween([brick('m', 50)], around, { under: 9 })).toEqual([brick('m', 8)]);
    expect(ordersBetween([brick('m', 5)], around, { top: 10 })).toEqual([brick('m', 12)]);
    expect(ordersBetween([brick('m', 11)], around, { over: 10 })).toEqual([]);
  });

  it('places them to be read in a layout just before a child, or after the last', () => {
    const last = { x: 10, y: 100, width: 40, height: 20 };
    expect(slotPlaces(LAYOUT_COLUMN, { x: 10, y: 50 }, last, 2)).toEqual([
      { x: 10, y: 49.5 },
      { x: 10, y: 49.75 },
    ]);
    expect(slotPlaces(LAYOUT_COLUMN, undefined, last, 1)).toEqual([{ x: 10, y: 121 }]);
    expect(slotPlaces(LAYOUT_ROW, { x: 10, y: 50 }, last, 1)).toEqual([{ x: 9.75, y: 50 }]);
    expect(slotPlaces(LAYOUT_GRID, undefined, last, 1)).toEqual([{ x: 50, y: 100 }]);
    expect(slotPlaces(LAYOUT_NONE, undefined, last, 1)).toEqual([]);
    expect(slotPlaces(LAYOUT_COLUMN, undefined, undefined, 1)).toEqual([]);
  });
});

describe('a page read empty', () => {
  it('asks for its rows again once the board changed', () => {
    const lists = new Layers();
    lists.take('', { total: 0, from: 0, rows: [] });
    expect(lists.missing(0, 0)).toEqual([]);
    lists.stale();
    expect(lists.missing(0, 0)).toEqual([{ list: '', from: 0 }]);
  });
});
