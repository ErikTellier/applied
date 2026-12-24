// The page's facts in the shell's inspector panel (docs/specs/whiteboard-shell.md, item 5): its
// kind, Folder, Created, then Edited, Objects and Links to only when known; the times said as the
// design says them, the counts with their thousands apart.
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import { countText, holdsOf, pageInfo, whenText } from '../../src/ui/shell/page-info.js';

// The local time as the API would give it, in UTC
const iso = (...parts: [number, number, number, number, number]): string =>
  new Date(...parts).toISOString();

const NOW = new Date(2026, 11, 13, 15, 0);

const page = (id: number, title: string, extra: Partial<NotebookPage> = {}): NotebookPage => ({
  id,
  section: 1,
  parent: 0,
  ord: id,
  title,
  created: iso(2026, 11, 2, 9, 30),
  region: id,
  view: null,
  ...extra,
});

const NOTEBOOK: Notebook = {
  sections: [{ id: 1, name: 'Shop', colour: 0, ord: 0 }],
  pages: [page(1, 'Checkout flow'), page(2, 'Data model'), page(3, 'API')],
};

describe('whenText', () => {
  it('says just now, today, yesterday, else the day', () => {
    expect(whenText(new Date(NOW.getTime() - 20_000).toISOString(), NOW)).toBe('Just now');
    expect(whenText(iso(2026, 11, 13, 10, 42), NOW)).toBe('Today, 10:42');
    expect(whenText(iso(2026, 11, 12, 18, 5), NOW)).toBe('Yesterday, 18:05');
    expect(whenText(iso(2026, 11, 2, 9, 30), NOW)).toBe('2 Dec 2026');
    expect(whenText('', NOW)).toBe('');
    expect(whenText('not a time', NOW)).toBe('');
  });

  it('reads a time without its zone as UTC, as SQLite writes it', () => {
    const utc = new Date(Date.UTC(2026, 10, 1, 12, 0));
    expect(whenText('2026-11-01 12:00:00', NOW)).toBe(whenText(utc.toISOString(), NOW));
  });
});

describe('countText', () => {
  it('puts the thousands apart', () => {
    expect(countText(48)).toBe('48');
    expect(countText(1_000_000)).toBe('1 000 000');
  });
});

describe('pageInfo', () => {
  it('gives the kind, Folder and Created alone when the engine knows nothing more', () => {
    expect(pageInfo(page(1, 'Checkout flow'), NOTEBOOK, {}, NOW)).toEqual({
      kind: 'Whiteboard',
      title: 'Checkout flow',
      rows: [
        { label: 'Folder', value: 'Shop' },
        { label: 'Created', value: '2 Dec 2026' },
      ],
    });
  });

  it('adds Edited, Objects and Links to, each linked page once, itself and gone ones left out', () => {
    const info = pageInfo(
      page(1, 'Checkout flow'),
      NOTEBOOK,
      { edited: iso(2026, 11, 13, 10, 42), objects: 48, linksTo: [2, 3, 2, 1, 99] },
      NOW,
    );

    expect(info.rows).toEqual([
      { label: 'Folder', value: 'Shop' },
      { label: 'Created', value: '2 Dec 2026' },
      { label: 'Edited', value: 'Today, 10:42' },
      { label: 'Objects', value: '48' },
      {
        label: 'Links to',
        value: 'Data model, API',
        pages: [
          { id: 2, title: 'Data model' },
          { id: 3, title: 'API' },
        ],
      },
    ]);
  });
});

describe('holdsOf', () => {
  it('counts the tables, the views and the types, what there is none of left out', () => {
    const held = (tables: number, views: number, types: number): string =>
      holdsOf({ tables: { size: tables }, views: { size: views }, types: { size: types } });
    expect(held(6, 3, 2)).toBe('6 tables, 3 views, 2 types');
    expect(held(1, 1, 0)).toBe('1 table, 1 view');
    expect(held(0, 0, 0)).toBe('0 tables');
  });
});
