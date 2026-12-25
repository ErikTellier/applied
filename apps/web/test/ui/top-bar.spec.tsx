// @vitest-environment jsdom
// The top bar's path (docs/specs/top-bar-path.md): shown whole when it fits; folded into "…" from
// the top name down when it does not, the section, the name above and the page shown kept; "…"
// lists the hidden names and opens the pages among them (a folder is a name, not a link:
// docs/specs/page-tree-nesting.md). jsdom lays nothing out, so the path's widths are stubbed:
// it fits only once at most one page above is shown.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TopBar } from '../../src/ui/shell/top-bar.js';

const ancestors = [
  { id: 1, title: 'Diagram gallery' },
  { id: 2, title: 'Zoom into a service' },
  { id: 3, title: 'Order service' },
];

function bar(
  onOpenPage = vi.fn(),
  above = ancestors,
  folders = ['Diagrams'],
  shown = true,
): ReturnType<typeof vi.fn> {
  const noop = (): void => undefined;
  render(
    <TopBar
      folders={folders}
      ancestors={above}
      title="orders table"
      onOpenPage={onOpenPage}
      treeShown={shown}
      inspectorShown={shown}
      canBack={false}
      onTree={noop}
      onBack={noop}
      onUndo={noop}
      zoom={<button type="button">100%</button>}
      onInspector={noop}
    />,
  );
  return onOpenPage;
}

const path = (): HTMLElement => screen.getByRole('navigation', { name: 'Path' });

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  // The path overflows while more than one page above it is shown
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.querySelectorAll('.top-bar-ancestor').length > 1 ? 900 : 300;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('the top bar’s path', () => {
  it('shows a path that fits whole', () => {
    bar(vi.fn(), [{ id: 1, title: 'Diagram gallery' }]);

    expect(path().textContent).toBe('Diagrams/Diagram gallery/orders table');
    expect(screen.queryByRole('button', { name: 'Show the hidden pages' })).toBeNull();
  });

  it('has the tree, Back, Undo, the path, the zoom and the panel, nothing else', () => {
    bar(vi.fn(), [], [], false);

    expect(
      screen.getAllByRole('button').map((one) => one.getAttribute('aria-label') ?? one.textContent),
    ).toEqual([
      'Show the tree (Ctrl+Shift+\\)',
      'Back (Alt+Left)',
      'Undo (Ctrl+Z)',
      '100%',
      'Show the inspector (Ctrl+I)',
    ]);
  });

  it('folds the pages between its ends into "…", which lists and opens them', () => {
    const open = bar();

    expect(path().textContent).toBe('Diagrams/…/Order service/orders table');
    fireEvent.click(screen.getByRole('button', { name: 'Show the hidden pages' }));
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual(['Diagram gallery', 'Zoom into a service']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Zoom into a service' }));
    expect(open).toHaveBeenCalledWith(2);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('folds the folders inside the section too, as names that open nothing', () => {
    const open = bar(
      vi.fn(),
      [
        { id: 3, title: 'Order service' },
        { id: 4, title: 'Tables' },
      ],
      ['Diagrams', 'Cloud', 'AWS'],
    );

    expect(path().textContent).toBe('Diagrams/…/Tables/orders table');
    fireEvent.click(screen.getByRole('button', { name: 'Show the hidden pages' }));
    const items = screen.getAllByRole('menuitem').map((item) => item.textContent);
    expect(items).toEqual(['Cloud', 'AWS', 'Order service']);

    fireEvent.click(screen.getByRole('menuitem', { name: 'Cloud' }));
    expect(open).not.toHaveBeenCalled();
  });
});
