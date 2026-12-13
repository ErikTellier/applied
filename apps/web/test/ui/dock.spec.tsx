// @vitest-environment jsdom
// The dock and the tool's bar (docs/specs/whiteboard-shell.md, §3 and §4): the tools by their
// names and keys, the one in use pressed; the Insert menu; the bar of the tool in use, its
// choices sent as settings.
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STROKE_HIGHLIGHTER } from '@applied/contracts/stroke';
import { DEFAULT_TOOL_SETTINGS } from '../../src/board/tool-settings.js';
import { Dock } from '../../src/ui/shell/dock.js';
import { ToolBar } from '../../src/ui/shell/tool-bar.js';

afterEach(() => {
  cleanup();
});

const pressed = (name: string): string | null =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('Dock', () => {
  it('shows the tools, the one in use pressed, and makes one the tool', () => {
    const onTool = vi.fn();
    render(
      <Dock tool="ellipse" shape="ellipse" onTool={onTool} onImage={vi.fn()} onIcons={vi.fn()} />,
    );

    expect(pressed('Shapes (R, O, D)')).toBe('true');
    expect(pressed('Select (V)')).toBe('false');
    expect(screen.queryByRole('button', { name: /Eraser/ })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Draw (P)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shapes (R, O, D)' }));

    expect(onTool.mock.calls).toEqual([['pencil'], ['ellipse']]);
  });

  it("takes the Rectangle's tool for an outline", () => {
    const onTool = vi.fn();
    render(
      <Dock tool="select" shape="slanted" onTool={onTool} onImage={vi.fn()} onIcons={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Shapes (R, O, D)' }));
    expect(onTool).toHaveBeenCalledWith('rectangle');
  });

  it('opens Insert, runs Icon, and leaves Page card inert without its command', () => {
    const onIcons = vi.fn();
    render(
      <Dock tool="select" shape="rectangle" onTool={vi.fn()} onImage={vi.fn()} onIcons={onIcons} />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    const card = screen.getByRole('menuitem', { name: 'Page card' });
    expect(card.getAttribute('aria-disabled')).toBe('true');
    expect(card.getAttribute('title')).toBe('Drag a page from the tree');

    fireEvent.click(screen.getByRole('menuitem', { name: 'Icon' }));
    expect(onIcons).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('menu')).toBeNull();
  });
});

describe('ToolBar', () => {
  it('shows nothing for a tool without settings', () => {
    const { container } = render(
      <ToolBar tool="select" settings={DEFAULT_TOOL_SETTINGS} onSetting={vi.fn()} />,
    );

    expect(container.childElementCount).toBe(0);
  });

  it("shows the Shapes' blocks, Rectangle (R) pressed, and sends a choice", () => {
    const onSetting = vi.fn();
    render(<ToolBar tool="rectangle" settings={DEFAULT_TOOL_SETTINGS} onSetting={onSetting} />);

    expect(screen.getAllByRole('toolbar').map((bar) => bar.getAttribute('aria-label'))).toEqual([
      'Shape',
      'Fill',
      'Line',
    ]);
    expect(pressed('Rectangle (R)')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Diamond (D)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Dashed line' }));

    expect(onSetting.mock.calls).toEqual([
      ['shapes', 'shape', 'diamond'],
      ['shapes', 'line', 'dashed'],
    ]);
  });

  it("shows the Draw's pens by the ribbon's names, a highlighter setting its kind and colour", () => {
    const onSetting = vi.fn();
    render(<ToolBar tool="pencil" settings={DEFAULT_TOOL_SETTINGS} onSetting={onSetting} />);

    expect(pressed('Black pen')).toBe('true');
    expect(pressed('Medium')).toBe('true');

    fireEvent.click(screen.getByRole('button', { name: 'Yellow highlighter' }));
    expect(onSetting.mock.calls).toEqual([
      ['draw', 'kind', STROKE_HIGHLIGHTER],
      ['draw', 'color', 4],
    ]);
  });

  it('leaves the heads out for the Line', () => {
    render(<ToolBar tool="line" settings={DEFAULT_TOOL_SETTINGS} onSetting={vi.fn()} />);

    expect(screen.queryByRole('toolbar', { name: 'Heads' })).toBeNull();
    expect(screen.getByRole('toolbar', { name: 'Path' })).toBeTruthy();
  });
});
