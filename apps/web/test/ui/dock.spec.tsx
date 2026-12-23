// @vitest-environment jsdom
// The dock and the tool's bar (docs/specs/whiteboard-shell.md, §3 and §4): the tools by their
// names and keys, the one in use pressed; the Insert menu; the bar of the tool in use, its
// choices sent as settings.
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import { DEFAULT_TOOL_SETTINGS } from '../../src/board/tool-settings.js';
import { Dock } from '../../src/ui/shell/dock.js';
import { ToolBar } from '../../src/ui/shell/tool-bar.js';
import type { Tool } from '../../src/board/shell-store.js';
import { boardPaints } from '../../src/board/palette-glsl.js';
import { PageDesignContext } from '../../src/ui/page-design.js';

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

  it("has a database page's tools in the place of the shapes, icons alone", async () => {
    const onTool = vi.fn();
    render(
      <Dock
        tool="table"
        database
        shape="rectangle"
        onTool={onTool}
        onImage={vi.fn()}
        onIcons={vi.fn()}
      />,
    );

    const table = await screen.findByRole('button', { name: 'Table (T)' });
    expect(table.getAttribute('aria-pressed')).toBe('true');
    expect(table.textContent).toBe('');
    expect(screen.queryByRole('button', { name: /^(Shapes|Arrow|Frame)/ })).toBeNull();

    for (const name of ['Relation (R)', 'Enum (E)', 'Named type (Y)', 'Group (G)', 'Text (X)']) {
      expect(screen.getByRole('button', { name }).title).toBe(name);
      fireEvent.click(screen.getByRole('button', { name }));
    }

    expect(onTool.mock.calls.flat()).toEqual(['relation', 'enum', 'type', 'group', 'text']);
    expect(screen.getByRole('button', { name: 'Note (N)' })).toBeTruthy();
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

  // The page's own colours (docs/specs/page-settings.md, item 4)
  describe('on a page with its own colours', () => {
    const BRAND = 0x123456ff;
    const BRAND_ID = 40;

    const bar = async (tool: Tool, settings = DEFAULT_TOOL_SETTINGS) => {
      // The colours' code read before, then shown: it comes with a tool that has colours
      await import('../../src/ui/colour-picker.js');
      const onSetting = vi.fn();
      boardPaints.setOwn([[BRAND_ID, BRAND]]);
      render(
        <PageDesignContext
          value={{
            title: 'Checkout flow',
            colours: [
              { name: 'Brand', rgba: BRAND },
              { name: 'Surface', rgba: 0xffffffff },
            ],
            textStyles: [],
            applyTextStyle: vi.fn(),
          }}
        >
          <ToolBar tool={tool} settings={settings} onSetting={onSetting} />
        </PageDesignContext>,
      );
      await screen.findAllByText('Checkout flow');
      return onSetting;
    };

    it.each<[Tool, string, string, unknown[][]]>([
      ['rectangle', 'Fill', 'Brand fill', [['shapes', 'fill', BRAND_ID]]],
      ['arrow', 'Colour', 'Brand colour', [['arrow', 'color', BRAND_ID]]],
      ['line', 'Colour', 'Brand colour', [['arrow', 'color', BRAND_ID]]],
      ['text', 'Colour', 'Brand colour', [['text', 'color', BRAND_ID]]],
      ['note', 'Colour', 'Brand note', [['note', 'color', BRAND_ID]]],
      ['frame', 'Background', 'Brand background', [['frame', 'background', BRAND_ID]]],
      [
        'pencil',
        'Pens',
        'Brand pen',
        [
          ['draw', 'kind', STROKE_PEN],
          ['draw', 'color', BRAND_ID],
        ],
      ],
      [
        'pencil',
        'Highlighters',
        'Brand highlighter',
        [
          ['draw', 'kind', STROKE_HIGHLIGHTER],
          ['draw', 'color', BRAND_ID],
        ],
      ],
    ])(
      'offers them first to the %s, under the page’s name (%s)',
      async (tool, block, name, calls) => {
        const onSetting = await bar(tool);
        const colours = screen.getByRole('toolbar', { name: block });
        expect(colours.textContent.startsWith('Checkout flow')).toBe(true);
        expect(within(colours).getAllByRole('button')[0]?.getAttribute('aria-label')).toBe(name);
        fireEvent.click(within(colours).getByRole('button', { name }));
        expect(onSetting.mock.calls).toEqual(calls);
      },
    );

    it('presses the one held, a pen’s not shown as a highlighter’s', async () => {
      await bar('pencil', {
        ...DEFAULT_TOOL_SETTINGS,
        draw: { ...DEFAULT_TOOL_SETTINGS.draw, color: BRAND_ID },
      });
      expect(pressed('Brand pen')).toBe('true');
      expect(pressed('Brand highlighter')).toBe('false');
      expect(pressed('Black pen')).toBe('false');
    });

    it('stores the theme’s own colour when it is one', async () => {
      const onSetting = await bar('rectangle');
      fireEvent.click(screen.getByRole('button', { name: 'Surface fill' }));
      expect(onSetting.mock.calls).toEqual([['shapes', 'fill', 0]]);
    });
  });

  it('draws nothing more on a page without colours', () => {
    const { container } = render(
      <ToolBar tool="rectangle" settings={DEFAULT_TOOL_SETTINGS} onSetting={vi.fn()} />,
    );
    expect(container.querySelector('.colours, .colour-page, .shell-tool-theme')).toBeNull();
    expect(
      [...container.querySelectorAll('.shell-tool-block')].every((block) =>
        [...block.children].every((child) => child.tagName === 'BUTTON'),
      ),
    ).toBe(true);
  });
});
