// The tables of a note as grids (docs/specs/notes.md, functionality 3): cells, rows, columns,
// alignments, widths and sorting, written back as aligned Markdown.
import { ChangeSet, Text } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  deleteColumn,
  lineChanges,
  deleteRow,
  insertColumn,
  insertRow,
  moveColumn,
  moveRow,
  setAlign,
  setCell,
  setWidth,
  sortRows,
  toMarkdown,
  widthsOf,
  type Grid,
} from '../../src/notes/table-model.js';

const grid: Grid = {
  header: ['Case', 'Answer'],
  align: [null, 'right'],
  rows: [
    ['Lost key', '2'],
    ['A | B', ''],
  ],
};

describe('toMarkdown', () => {
  it('writes the columns lined up, alignment kept, pipes escaped', () => {
    expect(toMarkdown(grid)).toBe(
      [
        '| Case     | Answer |',
        '| -------- | -----: |',
        '| Lost key |      2 |',
        '| A \\| B   |        |',
      ].join('\n'),
    );
  });

  it('centers, and keeps three dashes at least', () => {
    expect(toMarkdown({ header: ['a', 'b'], align: ['center', 'left'], rows: [] })).toBe(
      '|  a  | b   |\n| :-: | :-- |',
    );
  });
});

describe('grid changes', () => {
  const shown = (next: Grid): string[][] => [next.header, ...next.rows];

  it('sets a cell, the header included', () => {
    expect(shown(setCell(grid, 0, 1, '3'))[1]).toEqual(['Lost key', '3']);
    expect(setCell(grid, -1, 0, 'Problem').header).toEqual(['Problem', 'Answer']);
  });

  it('adds, moves and deletes rows', () => {
    expect(insertRow(grid, 0).rows[0]).toEqual(['', '']);
    expect(insertRow(grid, 2).rows).toHaveLength(3);
    expect(moveRow(grid, 0, 1).rows.map((row) => row[0])).toEqual(['A | B', 'Lost key']);
    expect(moveRow(grid, 0, -1)).toBe(grid);
    expect(deleteRow(grid, 0).rows).toEqual([['A | B', '']]);
  });

  it('adds, moves, aligns and deletes columns, never the last one', () => {
    const wider = insertColumn(grid, 1, 'Owner');
    expect(wider.header).toEqual(['Case', 'Owner', 'Answer']);
    expect(wider.align).toEqual([null, null, 'right']);
    expect(wider.rows[0]).toEqual(['Lost key', '', '2']);
    expect(moveColumn(grid, 1, -1).header).toEqual(['Answer', 'Case']);
    expect(setAlign(grid, 0, 'center').align).toEqual(['center', 'right']);
    const narrow = deleteColumn(grid, 0);
    expect(narrow.header).toEqual(['Answer']);
    expect(deleteColumn(narrow, 0)).toBe(narrow);
  });

  it('sorts the rows by a column: numbers as numbers, empty cells last', () => {
    const scores: Grid = {
      header: ['Name', 'Score'],
      align: [null, null],
      rows: [
        ['item 10', '9'],
        ['item 2', ''],
        ['Item 1', '10'],
        ['', '2'],
      ],
    };
    const names = (sorted: Grid, column: number): string[] =>
      sorted.rows.map((row) => row[column] ?? '');
    expect(names(sortRows(scores, 0, false), 0)).toEqual(['Item 1', 'item 2', 'item 10', '']);
    expect(names(sortRows(scores, 0, true), 0)).toEqual(['item 10', 'item 2', 'Item 1', '']);
    expect(names(sortRows(scores, 1, false), 1)).toEqual(['2', '9', '10', '']);
    expect(names(sortRows(scores, 1, true), 1)).toEqual(['10', '9', '2', '']);
  });

  it('keeps widths set by hand in a comment under the table, through column changes', () => {
    const wide = setWidth(grid, 1, 199.6);
    expect(wide.widths).toEqual([null, 200]);
    expect(toMarkdown(wide).split('\n').at(-1)).toBe('<!-- widths: auto 200 -->');
    expect(setWidth(grid, 0, 10).widths).toEqual([80, null]);
    expect(toMarkdown(setWidth(wide, 1, null))).toBe(toMarkdown(grid));
    expect(insertColumn(wide, 0).widths).toEqual([null, null, 200]);
    expect(moveColumn(wide, 1, -1).widths).toEqual([200, null]);
    expect(deleteColumn(wide, 0).widths).toEqual([200]);
    expect(widthsOf('<!-- widths: auto 200 -->')).toEqual([null, 200]);
    expect(widthsOf('<!-- a comment -->')).toBeNull();
  });
});

describe('lineChanges', () => {
  const TABLE = '| A | B |\n| --- | --- |\n| 1 | 2 |';

  function changesTo(after: string, length: number): ChangeSet {
    return ChangeSet.of(lineChanges(TABLE, after, 0), length);
  }

  it('gives nothing for the same text', () => {
    expect(lineChanges(TABLE, TABLE, 0)).toEqual([]);
  });

  it('touches only what differs in the line, from where the table starts', () => {
    const changes = lineChanges(TABLE, TABLE.replace('| 1 |', '| 12 |'), 10);

    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({ insert: '2' });
    expect(changes[0]?.from).toBe(changes[0]?.to);
  });

  it('ends on the new text, whatever changed', () => {
    const after = '| A long | B |\n| ------ | --- |\n| 1      | 2 |';
    const doc = Text.of(TABLE.split('\n'));

    expect(changesTo(after, doc.length).apply(doc).toString()).toBe(after);
  });

  it('ends on the new text when a row was added', () => {
    const after = `${TABLE}\n| 3 | 4 |`;
    const doc = Text.of(TABLE.split('\n'));

    expect(changesTo(after, doc.length).apply(doc).toString()).toBe(after);
  });

  it('keeps both cells of two people typing in the same table at once, with a single table', () => {
    const doc = Text.of(TABLE.split('\n'));
    const mine = changesTo('| A | B |\n| ---- | --- |\n| me | 2 |', doc.length);
    const theirs = changesTo('| A | B |\n| --- | ---- |\n| 1 | you |', doc.length);

    const merged = theirs.map(mine, true).apply(mine.apply(doc)).toString();

    expect(merged).toContain('me');
    expect(merged).toContain('you');
    expect(merged.split('\n')).toHaveLength(3);
    expect(merged.match(/\| A /g)).toHaveLength(1);
  });
});
