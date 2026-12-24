// Ctrl+K's matching and grouping (docs/specs/whiteboard-shell.md, item 8): commands and pages
// ranked by how well their names match (accents and case ignored), the texts found parted into
// this page's and the others', the groups in the spec's order, and the arrows skipping the
// commands that cannot run.
import type { Notebook } from '../../src/api/notebook.js';
import type { Found } from '../../src/api/project.js';
import {
  matchRank,
  nextRunnable,
  paletteCommandsMatch,
  paletteGroups,
  palettePagesMatch,
  paletteTexts,
  type PaletteCommand,
} from '../../src/ui/shell/palette-match.js';

const command = (id: string, label: string, enabled?: boolean): PaletteCommand => ({
  id,
  label,
  run: () => undefined,
  ...(enabled === undefined ? {} : { enabled }),
});

const COMMANDS = [
  command('fit', 'Zoom to fit'),
  command('image', 'Insert an image'),
  command('page', 'New page'),
  command('selection', 'Zoom to selection', false),
];

const page = (id: number, section: number, title: string) => ({
  id,
  section,
  parent: 0,
  ord: id,
  title,
  created: '2026-12-01T10:00:00.000Z',
  region: id,
  view: null,
});

const NOTEBOOK: Notebook = {
  sections: [
    { id: 1, name: 'Shop', colour: 0, ord: 0 },
    { id: 2, name: 'Notes', colour: 1, ord: 1 },
  ],
  pages: [
    page(10, 1, 'Checkout flow'),
    page(11, 1, 'Checkout prototype'),
    page(12, 2, 'Café de la gare'),
    page(13, 2, 'Flow check'),
  ],
};

describe('matchRank', () => {
  it('ranks from the start, a word, anywhere, the words in any order, then the letters', () => {
    expect(matchRank('Zoom to fit', 'zoom')).toBe(0);
    expect(matchRank('Zoom to fit', 'fit')).toBe(1);
    expect(matchRank('Checkout', 'kout')).toBe(2);
    expect(matchRank('Zoom to fit', 'fit zoom')).toBe(3);
    expect(matchRank('Zoom to fit', 'ztf')).toBe(4);
    expect(matchRank('Zoom to fit', 'xyz')).toBeUndefined();
    expect(matchRank('Zoom to fit', '  ')).toBeUndefined();
  });

  it('ignores accents and case', () => {
    expect(matchRank('Café de la gare', 'CAFE')).toBe(0);
  });
});

describe('paletteCommandsMatch', () => {
  it('lists every command in order while nothing is typed', () => {
    expect(paletteCommandsMatch('', COMMANDS).map((entry) => entry.id)).toEqual([
      'fit',
      'image',
      'page',
      'selection',
    ]);
  });

  it('keeps those that match, best first, ties in their order', () => {
    expect(paletteCommandsMatch('zoom', COMMANDS).map((entry) => entry.id)).toEqual([
      'fit',
      'selection',
    ]);
    expect(paletteCommandsMatch('page', COMMANDS).map((entry) => entry.id)).toEqual(['page']);
    // "image" from a word's start ranks before "insert" by its letters
    expect(paletteCommandsMatch('ima', COMMANDS).map((entry) => entry.id)).toEqual(['image']);
  });
});

describe('palettePagesMatch', () => {
  it('finds the pages by title with their folder, best first, none while nothing is typed', () => {
    expect(palettePagesMatch('', NOTEBOOK)).toEqual([]);
    expect(palettePagesMatch('check', NOTEBOOK)).toEqual([
      { id: 10, title: 'Checkout flow', folder: 'Shop' },
      { id: 11, title: 'Checkout prototype', folder: 'Shop' },
      { id: 13, title: 'Flow check', folder: 'Notes' },
    ]);
  });
});

describe('paletteTexts', () => {
  const FOUND: Found = {
    pages: [],
    bricks: [
      { id: 1, text: 'Pay\nCard valid?', x: 0, y: 0, width: 10, height: 10, page: 10 },
      { id: 2, text: 'Card number', x: 5, y: 5, width: 10, height: 10, page: 11 },
    ],
  };

  it('parts the texts into this page and the others, each by its line', () => {
    const texts = paletteTexts(FOUND, 'card', 10, (id) => `Page ${String(id)}`);

    expect(texts.here).toEqual([
      {
        key: 'b1',
        label: 'Card valid?',
        detail: '',
        pick: { page: 10, object: '#1', box: { x: 0, y: 0, width: 10, height: 10 } },
      },
    ]);
    expect(texts.elsewhere.map((text) => [text.label, text.detail, text.pick])).toEqual([
      [
        'Card number',
        'Page 11',
        { page: 11, object: '#2', box: { x: 5, y: 5, width: 10, height: 10 } },
      ],
    ]);
  });
});

describe('a function found', () => {
  it('leads to its line in the panel of its page, having no place on the board', () => {
    const one = { id: 7, kind: 'function', text: 'refuse()', of: 'function', page: 10 };
    const found = { pages: [], bricks: [one] } as unknown as Found;
    expect(paletteTexts(found, 'refuse', 10, () => '').here[0]?.pick).toEqual({
      page: 10,
      line: { kind: 'function', id: 7 },
    });
  });
});

describe('paletteGroups', () => {
  it('orders the groups as the spec does and leaves the empty ones out', () => {
    const groups = paletteGroups(
      palettePagesMatch('zoom', NOTEBOOK),
      {
        here: [{ key: 'b1', label: 'Zoom', detail: '', pick: { page: 10 } }],
        elsewhere: [],
      },
      paletteCommandsMatch('zoom', COMMANDS),
    );

    expect(groups.map((group) => [group.name, group.items.length])).toEqual([
      ['On this page', 1],
      ['Commands', 2],
    ]);
  });

  it('moves over the commands that cannot run', () => {
    const items = paletteGroups([], { here: [], elsewhere: [] }, [
      command('a', 'A'),
      command('b', 'B', false),
      command('c', 'C'),
    ]).flatMap((group) => group.items);

    expect(nextRunnable(items, 0, 1)).toBe(2);
    expect(nextRunnable(items, 2, -1)).toBe(0);
    // At an end it stays put
    expect(nextRunnable(items, 2, 1)).toBe(2);
    expect(nextRunnable(items, -1, 1)).toBe(0);
  });
});
