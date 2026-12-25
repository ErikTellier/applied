// @vitest-environment jsdom
// The dock (docs/specs/one-simple-app.md, items 2 and 3) and the tool's bar (whiteboard-shell.md, §4): six
// buttons by their names and keys, the one in use pressed; the card of everything else; the bar of the tool in use, its
// choices sent as settings.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { STROKE_HIGHLIGHTER, STROKE_PEN } from '@applied/contracts/stroke';
import { DEFAULT_TOOL_SETTINGS } from '../../src/board/tool-settings.js';
import { Dock, type DockProps } from '../../src/ui/shell/dock.js';
// Fetched by the dock at its first use: here already, so that no test waits for it on a busy computer
import '../../src/ui/shell/everything.js';
import { ToolBar } from '../../src/ui/shell/tool-bar.js';
import type { Tool } from '../../src/board/shell-store.js';
import { boardPaints } from '../../src/board/palette-glsl.js';
import { PageDesignContext } from '../../src/ui/page-design.js';

// Its list comes on first use: loaded before the tests, not within the second a `findBy` waits
beforeAll(async () => {
  await import('../../src/ui/shell/everything.js');
}, 60_000);

afterEach(() => {
  cleanup();
});

const pressed = (name: string): string | null =>
  screen.getByRole('button', { name }).getAttribute('aria-pressed');

describe('Dock', () => {
  const dock = (props: Partial<DockProps> = {}) => {
    const calls = { onTool: vi.fn(), onImage: vi.fn(), onIcons: vi.fn(), onDone: vi.fn() };
    render(<Dock tool="select" shape="rectangle" {...calls} {...props} />);
    return calls;
  };
  const names = (): (string | null)[] =>
    within(screen.getByRole('toolbar', { name: 'Tools' }))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'));

  it('is six buttons, the one in use pressed, and makes one the tool', () => {
    const { onTool } = dock({ tool: 'ellipse', shape: 'ellipse' });

    expect(names()).toEqual([
      'Select (V)',
      'Shape (R, O, D)',
      'Arrow (A)',
      'Text (T)',
      'Note (N)',
      'Everything else (/)',
    ]);
    expect(pressed('Shape (R, O, D)')).toBe('true');
    expect(pressed('Select (V)')).toBe('false');
    expect(pressed('Everything else (/)')).toBe('false');

    fireEvent.click(screen.getByRole('button', { name: 'Arrow (A)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Shape (R, O, D)' }));
    expect(onTool.mock.calls).toEqual([['arrow'], ['ellipse']]);
  });

  it("has a database page's objects in the same places", async () => {
    const { onTool } = dock({ tool: 'table', database: true });

    expect(names()).toEqual([
      'Select (V)',
      'Table (T)',
      'Relation (R)',
      'Text (X)',
      'Note (N)',
      'Everything else (/)',
    ]);
    expect(pressed('Table (T)')).toBe('true');

    for (const name of ['Enum', 'Named type', 'Group']) {
      fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
      fireEvent.click(await screen.findByRole('button', { name }));
    }

    expect(onTool.mock.calls.flat()).toEqual(['enum', 'type', 'group']);
    fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
    expect(screen.queryByRole('button', { name: 'Pencil' })).toBeNull();
  });

  it("takes the Rectangle's tool for an outline", () => {
    const { onTool } = dock({ shape: 'slanted' });

    fireEvent.click(screen.getByRole('button', { name: 'Shape (R, O, D)' }));
    expect(onTool).toHaveBeenCalledWith('rectangle');
  });

  it('lights the last button for a tool of the card', () => {
    dock({ tool: 'pencil' });
    expect(pressed('Everything else (/)')).toBe('true');
  });

  it('opens the card by /, finds a tool by a word for it, Enter taking it', async () => {
    const { onTool, onDone } = dock();

    fireEvent.keyDown(window, { key: '/' });
    const field = await screen.findByRole('textbox', { name: 'Find a tool or an object' });
    expect(document.activeElement).toBe(field);
    fireEvent.change(field, { target: { value: 'phone' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(onTool).toHaveBeenCalledWith('frame');
    expect(onDone).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('has the remark on every kind of page', async () => {
    const { onTool } = dock({ database: true });

    fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
    const remark = await screen.findByRole('button', { name: 'Remark' });
    expect(remark.title).toBe('Remark (C)');
    fireEvent.click(remark);
    expect(onTool).toHaveBeenCalledWith('remark');
  });

  it('runs Icon, says how a page card is made, closes on Escape', async () => {
    const { onIcons, onDone } = dock();

    fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
    const card = await screen.findByRole('button', { name: 'Page card' });
    expect(card.getAttribute('aria-disabled')).toBe('true');
    expect(card.title).toBe('Drag a page from the tree');
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onDone).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Icon or prefab' }));
    expect(onIcons).toHaveBeenCalledTimes(1);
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
      // The colours' code comes with a tool that has colours: waited for itself, not for so many seconds
      await act(() => import('../../src/ui/colour-picker.js'));
      expect(screen.getAllByText('Checkout flow').length).toBeGreaterThan(0);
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
