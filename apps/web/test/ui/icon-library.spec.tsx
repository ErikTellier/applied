// @vitest-environment jsdom
// The icon library's card (docs/specs/icon-library.md, Key functionality 1 and 2): the search
// focused, filtering as each key is pressed and counting what it shows; the chips; a click picking
// an icon and keeping it in Recent; the arrows and Enter picking with the keyboard; Escape
// closing; an icon dragged carrying its name.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ICON_DRAG_TYPE, iconSetOf, type IconSet } from '../../src/board/icon-set.js';
import { IconLibrary } from '../../src/ui/icon-library.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const SET = iconSetOf({
  version: 'test',
  licence: 'ISC License',
  categories: ['Development', 'People'],
  icons: [
    ['cloud', [], [0]],
    ['database', ['storage'], [0]],
    ['hard-drive', ['storage'], [0]],
    ['server', [], [0]],
    ['user', ['person'], [1]],
    ['users', ['people'], [1]],
  ].map(([n, t, c]) => ({
    n: n as string,
    t: t as string[],
    c: c as number[],
    d: ['M4 4h16'],
  })),
});

async function shown() {
  const calls = { onPick: vi.fn(), onClose: vi.fn() };
  const load = (): Promise<IconSet> => Promise.resolve(SET);
  render(<IconLibrary title="Icon library" load={load} {...calls} />);
  await act(async () => {
    await Promise.resolve();
  });

  return calls;
}

const cells = (): string[] =>
  screen
    .queryAllByRole('button')
    .filter((button) => button.classList.contains('icon-cell'))
    .map((button) => button.getAttribute('aria-label') ?? '');

describe('IconLibrary', () => {
  it('opens on the search, every icon shown, and filters as each key is pressed', async () => {
    await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    expect(document.activeElement).toBe(search);
    expect(cells()).toEqual(['cloud', 'database', 'hard-drive', 'server', 'user', 'users']);
    expect(screen.getByText('6 icons')).toBeTruthy();
    expect(screen.getByText('Lucide · ISC licence').title).toBe('ISC License');

    fireEvent.change(search, { target: { value: 'stor' } });
    expect(cells()).toEqual(['database', 'hard-drive']);
    expect(screen.getByText('2 icons')).toBeTruthy();
  });

  it('keeps to the chip chosen', async () => {
    await shown();
    const chips = screen.getByRole('group', { name: 'Categories' });
    fireEvent.click(within(chips).getByRole('button', { name: 'People' }));
    expect(cells()).toEqual(['user', 'users']);
    fireEvent.click(within(chips).getByRole('button', { name: 'Recent' }));
    expect(cells()).toEqual([]);
    expect(screen.getByText('No icon placed yet')).toBeTruthy();
  });

  it('picks an icon clicked, and keeps it in Recent', async () => {
    const calls = await shown();
    fireEvent.click(screen.getByRole('button', { name: 'server' }));
    expect(calls.onPick).toHaveBeenCalledWith('server');

    fireEvent.click(screen.getByRole('button', { name: 'Recent' }));
    expect(cells()).toEqual(['server']);
  });

  it('moves with the arrows, picks with Enter and closes with Escape', async () => {
    const calls = await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowLeft' });
    expect(screen.getByRole('button', { name: 'database' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText(/database · storage/u)).toBeTruthy();

    fireEvent.keyDown(search, { key: 'Enter' });
    expect(calls.onPick).toHaveBeenCalledWith('database');

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(calls.onClose).toHaveBeenCalledOnce();
  });

  it('gives an icon dragged its name', async () => {
    await shown();
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (type: string, value: string) => data.set(type, value),
      effectAllowed: 'none',
    };
    fireEvent.dragStart(screen.getByRole('button', { name: 'user' }), { dataTransfer });
    expect(data.get(ICON_DRAG_TYPE)).toBe('user');
  });
});
