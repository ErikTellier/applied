// The tables of a note in the text (docs/specs/notes.md, functionality 3): read with their cells,
// the cell at a position, and a cell's inline Markdown.
import { markdown, markdownLanguage } from '@codemirror/lang-markdown';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import {
  cellAt,
  cellStart,
  inlineOf,
  tablesOf,
  type MarkdownTable,
} from '../../src/notes/tables.js';

function tables(doc: string): ReturnType<typeof tablesOf> {
  return tablesOf(EditorState.create({ doc, extensions: markdown({ base: markdownLanguage }) }));
}

describe('Markdown tables', () => {
  it('takes in the widths comment right under a table', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n<!-- widths: 120 auto -->\nText';
    const [table] = tables(doc);
    expect(table?.widths).toEqual([120, null]);
    expect(doc.slice(table?.from, table?.to)).toBe(
      '| a | b |\n| --- | --- |\n| 1 | 2 |\n<!-- widths: 120 auto -->',
    );
    expect(tables('| a |\n| --- |\n\n<!-- widths: 120 -->')[0]?.widths).toBeNull();
  });

  it('reads the header, the alignment and the rows, with where each cell starts', () => {
    const doc =
      'Text\n\n| Case | **Answer** |\n| :--- | ---: |\n| Lost key | Second |\n|  | x |\n\nafter';
    const [table] = tables(doc);
    expect(table?.header.map((cell) => cell.text)).toEqual(['Case', '**Answer**']);
    expect(table?.align).toEqual(['left', 'right']);
    expect(table?.rows.map((row) => row.map((cell) => cell.text))).toEqual([
      ['Lost key', 'Second'],
      ['', 'x'],
    ]);
    // Each cell where its text is: an empty one after the space of its pipe
    const at = (from: number, text: string): string => doc.slice(from, from + text.length);
    for (const cell of [...(table?.header ?? []), ...(table?.rows.flat() ?? [])]) {
      expect(at(cell.from, cell.text)).toBe(cell.text);
    }
    expect(doc.slice(table?.rows[1]?.[0]?.from, (table?.rows[1]?.[0]?.from ?? 0) + 2)).toBe(' |');
    expect(doc.slice(table?.from, table?.to)).toBe(
      '| Case | **Answer** |\n| :--- | ---: |\n| Lost key | Second |\n|  | x |',
    );
  });

  it('keeps escaped pipes in cells and fills short rows', () => {
    const [table] = tables('a | b\n--- | :---:\nx \\| y');
    expect(table?.align).toEqual([null, 'center']);
    expect(table?.rows).toEqual([
      [
        { text: 'x | y', from: 18 },
        { text: '', from: 24 },
      ],
    ]);
  });

  it('splits the inline Markdown of a cell', () => {
    expect(inlineOf('a **b** `c` [d](https://e.dev) ~~f~~ *g*')).toEqual([
      { kind: 'text', text: 'a ' },
      { kind: 'strong', text: 'b' },
      { kind: 'text', text: ' ' },
      { kind: 'code', text: 'c' },
      { kind: 'text', text: ' ' },
      { kind: 'link', text: 'd', href: 'https://e.dev' },
      { kind: 'text', text: ' ' },
      { kind: 'strike', text: 'f' },
      { kind: 'text', text: ' ' },
      { kind: 'em', text: 'g' },
    ]);
  });
});

describe('the cells of a table in the text', () => {
  const DOC = '| A | B |\n| --- | --- |\n| one | two |\n| three |  |';

  function tableOf(doc: string): MarkdownTable {
    const state = EditorState.create({
      doc,
      extensions: [markdown({ base: markdownLanguage })],
    });
    const [table] = tablesOf(state);
    if (table === undefined) {
      throw new Error('No table was read');
    }
    return table;
  }

  it('says where a cell starts, the header being row -1', () => {
    const table = tableOf(DOC);

    expect(DOC.slice(cellStart(table, -1, 1) ?? 0, (cellStart(table, -1, 1) ?? 0) + 1)).toBe('B');
    expect(DOC.slice(cellStart(table, 0, 1) ?? 0, (cellStart(table, 0, 1) ?? 0) + 3)).toBe('two');
  });

  it('says nothing of a cell that is not there', () => {
    const table = tableOf(DOC);

    expect(cellStart(table, 9, 0)).toBeNull();
    expect(cellStart(table, 0, 9)).toBeNull();
  });

  it('finds again the cell from where it starts, for every cell', () => {
    const table = tableOf(DOC);

    for (const [row, column] of [
      [-1, 0],
      [-1, 1],
      [0, 0],
      [0, 1],
      [1, 0],
      [1, 1],
    ] as const) {
      expect(cellAt(table, cellStart(table, row, column) ?? -1)).toEqual({ row, column });
    }
  });

  it('finds the cell from a position inside its text', () => {
    const table = tableOf(DOC);

    expect(cellAt(table, (cellStart(table, 0, 1) ?? 0) + 2)).toEqual({ row: 0, column: 1 });
  });

  it('finds nothing before the table', () => {
    const table = tableOf(`Text\n\n${DOC}`);

    expect(cellAt(table, 0)).toBeNull();
  });
});
