// @vitest-environment jsdom
// The replacement of words (docs/specs/one-simple-app.md, item 31): what will change is shown before anything is, on
// this page or on all of them; the button does what was shown; what is left out is said. And its step in the history of
// each page: one page's undone from that page, on the objects as they are known now.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { Notebook, NotebookPage } from '../../src/api/notebook.js';
import type { ReplaceAsk, ReplacePreview } from '../../src/api/replace.js';
import type { Undoable } from '../../src/board/history.js';
import { replaceOn } from '../../src/board/replacing.js';
import { SEARCH_WAIT_MS } from '../../src/ui/found-text.js';
import { ReplacePanel } from '../../src/ui/shell/replace-panel.js';

const PAGE: NotebookPage = {
  id: 1,
  section: 1,
  parent: 0,
  ord: 0,
  title: 'Checkout',
  created: '',
  region: 0,
  view: null,
};
const NOTEBOOK: Notebook = {
  sections: [{ id: 1, name: 'Shop', colour: 0, ord: 0 }],
  pages: [PAGE, { ...PAGE, id: 2, title: 'Later' }],
};
const PLACE = { x: 1, y: 2, width: 3, height: 4, before: 'the ', found: 'cart', after: ' page' };
const answer = (ask: ReplaceAsk): ReplacePreview => ({
  places: [
    { ...PLACE, page: 1, kind: 'brick', id: 7, times: 2, with: ask.with },
    ...(ask.page === undefined
      ? [{ ...PLACE, page: 2, kind: 'arrow' as const, id: 9, times: 1, with: ask.with }]
      : []),
  ],
  times: ask.page === undefined ? 3 : 2,
  objects: ask.page === undefined ? 2 : 1,
  listed: ask.page === undefined ? 2 : 1,
  pages: ask.page === undefined ? 2 : 1,
  locked: 1,
  kept: 0,
});

describe('ReplacePanel', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('shows what changes, on this page then on all, and replaces that', async () => {
    const preview = vi.fn((ask: ReplaceAsk) => Promise.resolve(answer(ask)));
    const onReplace = vi.fn(() => Promise.resolve(3));
    const onPick = vi.fn();
    render(
      <ReplacePanel
        words="cart"
        page={1}
        notebook={NOTEBOOK}
        onPick={onPick}
        onClose={vi.fn()}
        onReplace={onReplace}
        preview={preview}
      />,
    );
    const wait = () =>
      act(async () => {
        await vi.advanceTimersByTimeAsync(SEARCH_WAIT_MS + 10);
      });
    const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Replace' });

    // Nothing to press before the places are known
    expect(button().disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'basket' } });
    await wait();
    expect(preview).toHaveBeenLastCalledWith(
      { find: 'cart', with: 'basket', page: 1 },
      expect.anything(),
    );
    expect(screen.getByRole('status').textContent).toBe(
      '2 places in 1 object (left as they are: 1 locked)',
    );

    fireEvent.click(screen.getByRole('button', { name: 'All pages' }));
    expect(button().disabled).toBe(true);
    await wait();
    expect(screen.getByRole('status').textContent).toContain('3 places in 2 objects, on 2 pages');

    fireEvent.click(
      screen.getByRole('group', { name: 'Later' }).querySelector('button') ?? button(),
    );
    expect(onPick).toHaveBeenCalledWith({
      page: 2,
      object: 'a#9',
      box: { x: 1, y: 2, width: 3, height: 4 },
    });

    fireEvent.click(button());
    await wait();
    expect(onReplace).toHaveBeenCalledExactlyOnceWith({ find: 'cart', with: 'basket' });
    expect(screen.getByRole('status').textContent).toContain('Replaced 3 times');
  });
});

describe('ReplacePanel on a small table', () => {
  afterEach(cleanup);

  it('lists each cell, and counts those it does not list', async () => {
    const cell = { ...PLACE, page: 1, kind: 'brick' as const, id: 7, times: 1, with: 'x' };
    const preview = (): Promise<ReplacePreview> =>
      Promise.resolve({
        places: [cell, { ...cell, before: 'a ' }],
        times: 3,
        objects: 1,
        listed: 3,
        pages: 1,
        locked: 0,
        kept: 1,
      });
    render(
      <ReplacePanel
        words="cart"
        page={1}
        notebook={NOTEBOOK}
        onPick={vi.fn()}
        onClose={vi.fn()}
        onReplace={vi.fn()}
        preview={preview}
      />,
    );
    expect(await screen.findByText('And 1 more, replaced too')).toBeDefined();
    expect(screen.getByRole('group', { name: 'Checkout' }).querySelectorAll('button')).toHaveLength(
      2,
    );
    expect(screen.getByRole('status').textContent).toBe(
      '3 places in 1 object (left as they are: 1 text it would break)',
    );
  });
});

describe('replaceOn', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('gives each page its step, undone on the objects as they are now', async () => {
    const update = (id: number) => ({ op: 'update', id, fields: { text: 'cart' } });
    const asked: { url: string; body: unknown }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init: { body: string }) => {
        asked.push({ url, body: JSON.parse(init.body) as unknown });
        return Promise.resolve(
          Response.json({
            times: 2,
            pages: [
              { page: 1, bricks: [7], arrows: [], undo: [update(7)] },
              { page: 2, bricks: [], arrows: [9], undo: [{ ...update(9), kind: 'arrow' }] },
            ],
          }),
        );
      }),
    );
    const steps = new Map<number, Undoable>();
    const refuse = vi.fn();
    const host = {
      saved: () => Promise.resolve(),
      sync: () => Promise.resolve(),
      // Deleted and made again since, the brick has another id
      idOf: (key: string) => (key === '#7' ? 70 : undefined),
      recordOn: (page: number, step: Undoable) => {
        steps.set(page, step);
      },
      refuse,
    };

    expect(await replaceOn(host, { find: 'cart', with: 'basket' })).toBe(2);
    expect([...steps.keys()]).toEqual([1, 2]);

    steps.get(1)?.undo();
    await vi.waitFor(() => {
      expect(asked.at(-1)).toEqual({ url: '/v1/replace/undo', body: { changes: [update(70)] } });
    });
    steps.get(1)?.redo();
    await vi.waitFor(() => {
      expect(asked.at(-1)).toEqual({
        url: '/v1/replace',
        body: { find: 'cart', with: 'basket', page: 1, only: { bricks: [70], arrows: [] } },
      });
    });
    expect(refuse).not.toHaveBeenCalled();
  });
});
