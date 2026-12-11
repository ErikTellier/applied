// @vitest-environment jsdom
// The lists' edges (docs/specs/notebook.md, after step 4): a width snapped within its list's limits
// so the lists and their border take a multiple of 4 px; the arrows move an edge, a double click
// puts it back, and the widths are kept in the browser.
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import {
  ColumnEdge,
  DEFAULT_LIST_WIDTHS,
  snapWidth,
  useListWidths,
} from '../../src/ui/column-edge.js';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('snapWidth', () => {
  it('keeps the lists and their 1 px border on a multiple of 4', () => {
    for (const asked of [150, 203, 250, 333]) {
      expect((snapWidth('sections', asked) + snapWidth('pages', asked) + 1) % 4).toBe(0);
    }
    expect(snapWidth('sections', 200) + snapWidth('pages', 211) + 1).toBe(412);
  });

  it('keeps each list within its limits', () => {
    expect(snapWidth('sections', 10)).toBe(140);
    expect(snapWidth('pages', 5000)).toBe(499);
  });
});

describe('ColumnEdge', () => {
  it('moves by the arrows and goes back to the default width on a double click', () => {
    const onResize = vi.fn();
    render(<ColumnEdge list="pages" label="Resize the pages" width={243} onResize={onResize} />);
    const edge = screen.getByRole('separator', { name: 'Resize the pages' });

    fireEvent.keyDown(edge, { key: 'ArrowRight' });
    fireEvent.keyDown(edge, { key: 'ArrowLeft' });
    fireEvent.doubleClick(edge);
    expect(onResize.mock.calls).toEqual([
      ['pages', 259],
      ['pages', 227],
      ['pages', DEFAULT_LIST_WIDTHS.pages],
    ]);
  });
});

describe('useListWidths', () => {
  it('keeps the widths for the next session', () => {
    const first = renderHook(() => useListWidths());
    act(() => {
      first.result.current[1]('pages', 300);
    });
    expect(first.result.current[0].pages).toBe(299);

    const next = renderHook(() => useListWidths());
    expect(next.result.current[0]).toEqual({ sections: 200, pages: 299 });
  });
});
