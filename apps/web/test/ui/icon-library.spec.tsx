// @vitest-environment jsdom
// The icon library's card (docs/specs/icon-library.md, Key functionality 1 and 2): the search
// focused, opening on the suggestions, searching every icon as each key is pressed and counting
// what it finds; the chips; a click picking an icon and keeping it in Recent; the arrows and Enter
// picking with the keyboard; Escape, the close button and a press outside closing; an icon
// dragged carrying its name.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { ICON_DRAG_TYPE, iconSetOf, type IconSet } from '../../src/board/icon-set.js';
import { IconLibrary, LIBRARY_TOGGLE } from '../../src/ui/icon-library.js';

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
  it('opens on the search and the suggestions, and searches as each key is pressed', async () => {
    await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    expect(document.activeElement).toBe(search);
    // In SUGGESTED_ICONS' order
    expect(cells()).toEqual(['database', 'server', 'cloud', 'user', 'users', 'hard-drive']);
    expect(screen.getByText('Suggested for diagrams')).toBeTruthy();
    expect(screen.getByText('6 icons · Lucide').title).toBe('ISC License');

    fireEvent.change(search, { target: { value: 'stor' } });
    expect(cells()).toEqual(['database', 'hard-drive']);
    expect(screen.getByText('2 results')).toBeTruthy();

    fireEvent.change(search, { target: { value: 'zebra' } });
    expect(cells()).toEqual([]);
    expect(screen.getByText(/No icon matches “zebra”/u)).toBeTruthy();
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

    // Suggested: Recent first
    fireEvent.click(screen.getByRole('button', { name: 'Suggested' }));
    expect(cells()[0]).toBe('server');
    expect(screen.getByText('Recent', { selector: '.icon-section' })).toBeTruthy();
  });

  it('moves with the arrows, picks with Enter and closes with Escape', async () => {
    const calls = await shown();
    const search = screen.getByRole('textbox', { name: 'Search icons' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowRight' });
    fireEvent.keyDown(search, { key: 'ArrowLeft' });
    expect(screen.getByRole('button', { name: 'server' }).getAttribute('aria-selected')).toBe(
      'true',
    );
    expect(screen.getByText('server', { selector: '.icon-name' })).toBeTruthy();

    fireEvent.keyDown(search, { key: 'Enter' });
    expect(calls.onPick).toHaveBeenCalledWith('server');

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(calls.onClose).toHaveBeenCalledOnce();
  });

  it('closes on its close button and on a press outside it, not inside nor on its toggle', async () => {
    const calls = await shown();
    const outside = document.createElement('div');
    const toggle = document.createElement('button');
    toggle.setAttribute(LIBRARY_TOGGLE, '');
    document.body.append(outside, toggle);

    fireEvent.pointerDown(screen.getByRole('textbox', { name: 'Search icons' }));
    fireEvent.pointerDown(toggle);
    expect(calls.onClose).not.toHaveBeenCalled();

    fireEvent.pointerDown(outside);
    expect(calls.onClose).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(calls.onClose).toHaveBeenCalledTimes(2);
    outside.remove();
    toggle.remove();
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
