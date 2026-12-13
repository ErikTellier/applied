// @vitest-environment jsdom
// The page's states (criterion 9 of docs/specs/whiteboard-engine.md, criterion 8 of
// engine-optimisation.md), the API and the engine faked: nothing over the board while its
// description loads, the API failing and its retry, no board, a browser without WebGL 2, then
// the board shown, its stats with ?stats, stopped when the page goes; the shell around it
// (notebook.md): the title and the saving's state, the ribbon's tools and commands and the zoom
// driving the engine, an empty board's hint; the inspector (inspector.md) shown from the engine's
// store as the ribbon's selection tab.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { BoardDescription } from '../../src/api/client.js';
import type { Notebook } from '../../src/api/notebook.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import type { BoardEngine } from '../../src/board/board-engine.js';
import { History } from '../../src/board/history.js';
import { InspectorStore } from '../../src/board/inspector-state.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Pencil } from '../../src/board/pencil.js';
import { Selection } from '../../src/board/selection.js';
import { SelectionBoxStore } from '../../src/board/selection-box.js';
import { ShellStore } from '../../src/board/shell-store.js';
import { ToolSettingsStore } from '../../src/board/tool-settings.js';
import { BoardPage, type BoardPageDependencies } from '../../src/board/board-page.js';

// A board of 3 squares in one chunk
const BOARD: BoardDescription = {
  title: 'My notebook',
  titleRev: 0,
  version: 1,
  seq: 0,
  baked: 0,
  count: 3,
  orders: { top: 4, bottom: 0 },
  bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  chunks: [{ cx: 0, cy: 0, count: 3, rev: 0 }],
  preview: { cx: 0, cy: 0, columns: 2, rows: 2, rev: 0 },
  live: [],
  arrows: { rev: 0, count: 0 },
  liveArrows: [],
  portals: [],
  pageThumbs: [],
};

// The notebook the fake engine shows: two sections, the first with a page and its subpage
const NOTEBOOK: Notebook = {
  sections: [
    { id: 1, name: 'Notes', colour: 2, ord: 0 },
    { id: 2, name: 'Plans', colour: 3, ord: 1 },
  ],
  pages: [page(1, 1, 0, 'Geometry', 0), page(2, 1, 1, 'Welds', 1), page(3, 2, 0, 'Floor', 0)],
};

function page(id: number, section: number, parent: number, title: string, ord: number) {
  return {
    id,
    section,
    parent,
    ord,
    title,
    created: '2026-12-11T09:30:00.000Z',
    kind: 'whiteboard' as const,
    region: id === 1 ? 0 : id,
    view: null,
  };
}

function fakeEngine(): BoardEngine {
  const layer = new LiveLayer();
  const editor = new BoardEditor(layer, () => new Promise(() => undefined));

  return {
    pageThumb: vi.fn(() => undefined),
    view: { centerX: 10, centerY: 20, scale: 0.5 },
    stats: {
      mode: 'squares',
      drawnSquares: 3,
      drawnTexts: 2,
      textsMode: 'gpu',
      htmlTexts: 0,
      totalSquares: 3,
      loadedChunks: 1,
      totalChunks: 1,
      drawnTiles: 0,
      drawCalls: 1,
      gpuBytes: 2 * 1024 * 1024,
      imageBytes: 0,
      imagesTextured: 0,
      iconsDrawn: 0,
      iconCells: 0,
      liveBricks: 0,
      pendingChanges: 0,
      tileBytes: 0,
      waitingChunks: 0,
      gridAlpha: 1,
      drawMs: 0.5,
      drawAt: 0,
      previewAt: 120,
      squaresAt: undefined,
    },
    editor,
    selection: new Selection(layer, editor),
    pencil: new Pencil(),
    toolSettings: new ToolSettingsStore(),
    setToolSetting: vi.fn(),
    shell: new ShellStore({
      tool: 'select',
      zoom: 50,
      save: 'saved',
      empty: false,
      title: 'Architecture du paiement',
      uiHidden: false,
      hasSelection: false,
      unreadable: false,
      library: 'closed',
      notebook: NOTEBOOK,
      page: 1,
      canBack: false,
      canForward: false,
    }),
    inspector: new InspectorStore(),
    history: new History(editor),
    pointer: undefined,
    viewport: { width: 1280, height: 800 },
    description: BOARD,
    lastSyncAt: undefined,
    pollFailing: false,
    setTool: vi.fn(),
    zoomBy: vi.fn(),
    zoomTo: vi.fn(),
    fitAll: vi.fn(),
    zoomToSelection: vi.fn(),
    setUiHidden: vi.fn(),
    rename: vi.fn(() => Promise.resolve()),
    edit: vi.fn(),
    duplicate: vi.fn(),
    groupTables: vi.fn(),
    showProblem: vi.fn(),
    setProblems: vi.fn(),
    arrangeTables: vi.fn(),
    databaseEditing: vi.fn(() => undefined),
    databaseGroups: vi.fn(() => undefined),
    databaseFocus: vi.fn(() => undefined),
    showBlock: vi.fn(),
    detailOf: vi.fn(() => undefined),
    setDetail: vi.fn(),
    model: {
      openPicker: vi.fn(),
      place: vi.fn(),
      related: vi.fn(() => []),
      addRelated: vi.fn(),
      pagesOf: vi.fn(() => []),
      showOn: vi.fn(),
      showProblem: vi.fn(),
      deleteFromModel: vi.fn(),
      answer: vi.fn(),
    },
    database: vi.fn(),
    stack: vi.fn(),
    stackable: vi.fn(() => ({ front: false, forward: false, backward: false, back: false })),
    group: vi.fn(),
    ungroup: vi.fn(),
    toggleLock: vi.fn(),
    selectionBox: new SelectionBoxStore(),
    align: vi.fn(),
    distribute: vi.fn(),
    selectAll: vi.fn(),
    openContextMenu: vi.fn(),
    closeContextMenu: vi.fn(),
    removeSelected: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    copy: vi.fn(),
    cut: vi.fn(),
    paste: vi.fn(),
    addImages: vi.fn(),
    originalProportions: vi.fn(),
    openLibrary: vi.fn(),
    closeLibrary: vi.fn(),
    placeIcon: vi.fn(),
    replaceIcon: vi.fn(),
    portalAction: vi.fn(),
    notebook: {
      openPage: vi.fn(),
      addCard: vi.fn(),
      addView: vi.fn(),
      find: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      addSection: vi.fn(),
      addPage: vi.fn(),
      renameSection: vi.fn(),
      recolourSection: vi.fn(),
      deleteSection: vi.fn(),
      renamePage: vi.fn(() => Promise.resolve()),
      foldPage: vi.fn(),
      deletePage: vi.fn(),
      arrange: vi.fn(),
    },
    focus: vi.fn(),
    level: 0,
    stop: vi.fn(),
  };
}

// Dependencies answering a board of 3 squares, the engine starting, unless changed
function dependencies(changes: Partial<BoardPageDependencies> = {}): BoardPageDependencies {
  const engine = fakeEngine();

  return {
    loadBoard: vi.fn(() => Promise.resolve(BOARD)),
    startBoard: vi.fn(() => Promise.resolve(engine)),
    ...changes,
  };
}

// jsdom measures nothing: the ribbon's overflow sees every item on its line
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  },
);

afterEach(() => {
  cleanup();
});

describe('BoardPage (criterion 9)', () => {
  it('shows no message over the board while its description loads', async () => {
    const slow = dependencies({ loadBoard: () => new Promise<BoardDescription>(() => undefined) });

    render(<BoardPage dependencies={slow} />);

    await waitFor(() => {
      expect(screen.getByTestId('board-host')).toBeDefined();
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(slow.startBoard).not.toHaveBeenCalled();
  });

  it('shows the error when the API fails, and loads again on retry', async () => {
    const loadBoard = vi
      .fn<BoardPageDependencies['loadBoard']>()
      .mockRejectedValueOnce(new Error('502'))
      .mockResolvedValueOnce(BOARD);
    const failing = dependencies({ loadBoard });

    render(<BoardPage dependencies={failing} />);

    expect(await screen.findByText('The board could not be loaded')).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => {
      expect(failing.startBoard).toHaveBeenCalledOnce();
    });
    expect(loadBoard).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('The board could not be loaded')).toBeNull();
  });

  it('shows a message when the API describes no board, without starting the engine', async () => {
    const empty = dependencies({ loadBoard: () => Promise.resolve(null) });

    render(<BoardPage dependencies={empty} />);

    expect(await screen.findByText('No board')).toBeDefined();
    expect(screen.getByText('pnpm seed --count 100000')).toBeDefined();
    expect(empty.startBoard).not.toHaveBeenCalled();
  });

  it('shows the WebGL message when the engine cannot start, WebGL 2 missing', async () => {
    const refused = dependencies({ startBoard: () => Promise.reject(new Error('no context')) });

    render(<BoardPage dependencies={refused} />);

    expect(await screen.findByText('This browser cannot show the board')).toBeDefined();
  });

  it('starts the engine in its host once loaded, no message left', async () => {
    const ready = dependencies();

    render(<BoardPage dependencies={ready} />);

    await waitFor(() => {
      expect(ready.startBoard).toHaveBeenCalledOnce();
    });
    const [host, described] = vi.mocked(ready.startBoard).mock.calls[0] ?? [];
    expect(host).toBe(screen.getByTestId('board-host'));
    expect(described).toBe(BOARD);
    expect(screen.queryByRole('status')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the stats only with showStats', async () => {
    const { unmount } = render(<BoardPage dependencies={dependencies()} />);
    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });
    expect(screen.queryByTestId('stats')).toBeNull();
    unmount();

    render(<BoardPage dependencies={dependencies()} showStats />);

    expect(await screen.findByText('Bricks on the board')).toBeDefined();
    expect(screen.getByText('10, 20')).toBeDefined();
    expect(screen.getByText('bricks')).toBeDefined();
    expect(screen.getByText('1 / 1')).toBeDefined();
    expect(screen.getByText('2.0 MB (bricks 2.0 MB)')).toBeDefined();
  });

  it('stops the engine when the page goes', async () => {
    const engine = fakeEngine();
    const ready = dependencies({ startBoard: () => Promise.resolve(engine) });
    const { unmount } = render(<BoardPage dependencies={ready} />);
    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });

    unmount();

    expect(engine.stop).toHaveBeenCalledOnce();
  });
});

describe('BoardPage, the shell (notebook.md, step 1)', () => {
  // The page shown on a fake engine, once ready. Its stores' changes are awaited (findBy): under
  // load, a change may come before React has subscribed to the store
  async function shown(engine = fakeEngine()) {
    render(
      <BoardPage dependencies={dependencies({ startBoard: () => Promise.resolve(engine) })} />,
    );
    await screen.findByRole('button', { name: 'Select (V)' });
    return engine;
  }

  it('shows the project in the title bar, the page in its header, and the saving’s state', async () => {
    const engine = await shown();

    expect(screen.getByRole('button', { name: 'Architecture du paiement' })).toBeDefined();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Geometry');
    expect(screen.getByText('11 December 2026')).toBeDefined();
    expect(document.title).toBe('Geometry – Architecture du paiement');
    expect(screen.getByText('Saved')).toBeDefined();

    act(() => {
      engine.shell.set({ save: 'offline', title: 'Flux', page: 2 });
    });

    expect(await screen.findByText('Offline')).toBeDefined();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Welds');
    expect(document.title).toBe('Welds – Flux');
  });

  it('renames the project from the title bar and the page from its header', async () => {
    const engine = await shown();

    fireEvent.click(screen.getByRole('button', { name: 'Architecture du paiement' }));
    const project = screen.getByRole('textbox', { name: 'Project name' });
    fireEvent.change(project, { target: { value: 'Flux' } });
    fireEvent.keyDown(project, { key: 'Enter' });
    expect(engine.rename).toHaveBeenCalledWith('Flux');

    fireEvent.click(within(screen.getByRole('heading', { level: 1 })).getByRole('button'));
    const title = screen.getByRole('textbox', { name: 'Page title' });
    fireEvent.change(title, { target: { value: 'Shapes' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(engine.notebook.renamePage).toHaveBeenCalledWith(1, 'Shapes');
  });

  it('lists the sections and the pages of the one shown, indented, and opens them', async () => {
    const engine = await shown();

    const sections = screen.getByRole('list', { name: 'Sections' });
    const pages = screen.getByRole('list', { name: 'Pages' });
    expect(sections.textContent).toContain('Notes');
    expect(sections.textContent).toContain('Plans');
    expect(pages.querySelectorAll('li[aria-level]').length).toBe(2);
    expect(pages.querySelector('[aria-current="page"]')?.textContent).toContain('Geometry');
    expect(pages.querySelector('[aria-level="2"]')?.textContent).toContain('Welds');

    fireEvent.click(within(pages).getByRole('button', { name: 'Welds' }));
    expect(engine.notebook.openPage).toHaveBeenCalledWith(2);

    // A section opened: its first page
    fireEvent.click(screen.getByRole('button', { name: 'Plans' }));
    expect(engine.notebook.openPage).toHaveBeenCalledWith(3);

    fireEvent.click(screen.getByRole('button', { name: '+ Add page' }));
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: '+ Add section' }));
    expect(engine.notebook.addSection).toHaveBeenCalled();
  });

  it('renames, recolours and deletes from the lists, a section after a confirmation', async () => {
    const engine = await shown();

    fireEvent.doubleClick(screen.getByRole('button', { name: 'Welds' }));
    const field = screen.getByRole('textbox', { name: 'Page title' });
    fireEvent.change(field, { target: { value: 'Seams' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(engine.notebook.renamePage).toHaveBeenCalledWith(2, 'Seams');

    fireEvent.click(screen.getByRole('button', { name: 'More for section Plans' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Colour Red' }));
    expect(engine.notebook.recolourSection).toHaveBeenCalledWith(2, 6);

    fireEvent.click(screen.getByRole('button', { name: 'More for section Plans' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete section…' }));
    expect(engine.notebook.deleteSection).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete “Plans” and its 1 pages/)).toBeDefined();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(engine.notebook.deleteSection).toHaveBeenCalledWith(2);

    const pages = within(screen.getByRole('list', { name: 'Pages' }));
    fireEvent.contextMenu(pages.getByRole('button', { name: 'Geometry' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New subpage' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Whiteboard' }));
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1, 1, 'whiteboard');

    fireEvent.contextMenu(screen.getByRole('button', { name: 'Welds' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete page' }));
    expect(engine.notebook.deletePage).toHaveBeenCalledWith(2);
  });

  it('has the lists, Back and Forward in the fixed bar; Alt+Left, Alt+Right, Ctrl+Alt+N and Ctrl+Shift+H', async () => {
    const engine = await shown();
    const fixed = within(screen.getByRole('toolbar', { name: 'Always there' }));
    const back = fixed.getByRole('button', { name: 'Back (Alt+Left)' });
    const forward = fixed.getByRole('button', { name: 'Forward (Alt+Right)' });

    expect(back.getAttribute('aria-disabled')).toBe('true');
    expect(forward.getAttribute('aria-disabled')).toBe('true');
    act(() => {
      engine.shell.set({ canBack: true, canForward: true });
    });
    await waitFor(() => {
      expect(back.getAttribute('aria-disabled')).toBeNull();
    });
    fireEvent.click(back);
    expect(engine.notebook.back).toHaveBeenCalledOnce();
    fireEvent.click(forward);
    expect(engine.notebook.forward).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(engine.notebook.back).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(engine.notebook.forward).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', ctrlKey: true, altKey: true });
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1, 1);

    fireEvent.keyDown(window, { key: 'H', code: 'KeyH', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show the lists (Ctrl+Shift+H)' }));
    expect(screen.getByRole('navigation', { name: 'Notebook' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Hide the lists (Ctrl+Shift+H)' }));
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
  });

  it('chooses a tool through the engine, giving the keyboard back to the board', async () => {
    const engine = await shown();

    expect(screen.getByRole('button', { name: 'Select (V)' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Rectangle (R)' }));

    expect(engine.setTool).toHaveBeenCalledWith('rectangle');
    expect(engine.focus).toHaveBeenCalled();
  });

  it("runs the ribbon's commands, each tab its own, Ctrl+F1 hiding the line", async () => {
    const engine = await shown();

    expect(screen.getByRole('tab', { name: 'Home' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Undo (Ctrl+Z)' }));
    expect(engine.undo).toHaveBeenCalledOnce();

    expect(screen.getAllByRole('tab').map((tab) => tab.textContent)).toEqual([
      'File',
      'Home',
      'View',
    ]);
    fireEvent.click(screen.getByRole('tab', { name: 'View' }));
    // The fixed bar stays on every tab, its tool button showing the tool (ribbon-unified.md)
    expect(screen.getByRole('button', { name: 'Undo (Ctrl+Z)' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Tool in use: Select' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Rectangle' }));
    expect(engine.setTool).toHaveBeenCalledWith('rectangle');
    const selection = screen.getByRole('button', { name: 'Zoom to selection (Shift+2)' });
    expect(selection.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(selection);
    expect(engine.zoomToSelection).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Zoom to fit (Shift+1)' }));
    expect(engine.fitAll).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: 'F1', ctrlKey: true });
    expect(screen.queryByRole('tabpanel')).toBeNull();
    expect(screen.getByRole('tab', { name: 'View' })).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Show the ribbon (Ctrl+F1)' }));
    expect(screen.getByRole('tabpanel', { name: 'View' })).toBeDefined();
  });

  it("applies Home's colour and text styles to the selection, disabled without one", async () => {
    const engine = await shown();
    const colour = screen.getByRole('button', { name: 'Text colour' });

    expect(colour.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(colour);
    expect(screen.queryByRole('button', { name: 'Colour Blue' })).toBeNull();

    act(() => {
      engine.shell.set({ hasSelection: true });
    });
    // The same "A" drop-down as the selection's tab (selection-tab.md, revision 3, item 4)
    fireEvent.click(screen.getByRole('button', { name: /^Text colour/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Colour Blue' }));
    expect(screen.queryByRole('button', { name: 'Colour Blue' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Bold' }));
    expect(vi.mocked(engine.edit).mock.calls).toEqual([
      ['color', 2],
      ['lineBold', true],
    ]);
  });

  it("shows the pens at Home's end while the Pencil is on, in place of the text", async () => {
    const engine = await shown();

    expect(screen.queryByRole('button', { name: 'Red pen' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Title' })).toBeDefined();
    act(() => {
      engine.shell.set({ tool: 'pencil' });
    });
    expect(await screen.findByRole('button', { name: 'Red pen' })).toBeDefined();
    expect(screen.queryByRole('button', { name: 'Title' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Red pen' }));
    expect(vi.mocked(engine.edit).mock.calls).toEqual([
      ['strokeKind', 0],
      ['color', 6],
    ]);
    expect(screen.getByRole('tab', { name: 'Home' }).getAttribute('aria-selected')).toBe('true');
  });

  it('zooms through the menu, the percent shown following (zoom-menu.md)', async () => {
    const engine = await shown();
    const pill = screen.getByRole('button', { name: 'Zoom 50%, menu' });

    expect(screen.queryByRole('menu')).toBeNull();
    fireEvent.click(pill);
    expect(pill.getAttribute('aria-expanded')).toBe('true');

    // − and + keep the menu open
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('button', { name: 'Zoom out' }));
    expect(engine.zoomBy).toHaveBeenNthCalledWith(1, 1.25);
    expect(engine.zoomBy).toHaveBeenNthCalledWith(2, 0.8);
    expect(screen.getByRole('menu')).toBeDefined();

    // The field: a percent typed and Enter
    const field = screen.getByRole('textbox', { name: 'Zoom percentage' });
    fireEvent.focus(field);
    fireEvent.change(field, { target: { value: '250%' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(engine.zoomTo).toHaveBeenCalledWith(2.5);

    // An item chosen closes the menu, the keyboard back to the board
    fireEvent.click(screen.getByRole('menuitem', { name: /Zoom to fit/ }));
    expect(engine.fitAll).toHaveBeenCalled();
    expect(engine.focus).toHaveBeenCalled();
    expect(screen.queryByRole('menu')).toBeNull();

    act(() => {
      engine.shell.set({ zoom: 125 });
    });

    expect(await screen.findByRole('button', { name: 'Zoom 125%, menu' })).toBeDefined();
  });

  it("gives the menu's other items to the engine, the selection's inert without one", async () => {
    const engine = await shown();
    const open = (): void => {
      fireEvent.click(screen.getByRole('button', { name: /^Zoom \d+%, menu$/ }));
    };

    open();
    const onSelection = screen.getByRole('menuitem', { name: /Zoom to selection/ });
    expect(onSelection.getAttribute('aria-disabled')).toBe('true');
    fireEvent.click(onSelection);
    expect(engine.zoomToSelection).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('menuitem', { name: /Zoom to 100%/ }));
    expect(engine.zoomTo).toHaveBeenCalledWith(1);

    open();
    fireEvent.click(screen.getByRole('menuitemcheckbox', { name: /Hand/ }));
    expect(engine.setTool).toHaveBeenCalledWith('hand');

    open();
    fireEvent.click(screen.getByRole('menuitem', { name: /Hide interface/ }));
    expect(engine.setUiHidden).toHaveBeenCalledWith(true);

    act(() => {
      engine.shell.set({ hasSelection: true });
    });
    open();
    fireEvent.click(screen.getByRole('menuitem', { name: /Zoom to selection/ }));
    expect(engine.zoomToSelection).toHaveBeenCalled();
  });

  it('hides the title, the tools and the inspector while the interface is hidden', async () => {
    const engine = await shown();

    expect(screen.getByRole('button', { name: 'Rectangle (R)' })).toBeDefined();
    act(() => {
      engine.shell.set({ uiHidden: true });
    });

    expect(screen.queryByRole('button', { name: 'Rectangle (R)' })).toBeNull();
    expect(screen.queryByText('Architecture du paiement')).toBeNull();
    expect(screen.getByRole('button', { name: 'Zoom 50%, menu' })).toBeDefined();
  });

  it('shows the hint of an empty board until a brick exists', async () => {
    const engine = await shown();

    expect(screen.queryByText(/The page is empty/)).toBeNull();
    act(() => {
      engine.shell.set({ empty: true });
    });

    expect(await screen.findByText(/Choose Rectangle \(R\)/)).toBeDefined();
  });

  it('says when part of the board cannot be read, offering a reload', async () => {
    const engine = await shown();

    expect(screen.queryByText(/could not be read/)).toBeNull();
    act(() => {
      engine.shell.set({ unreadable: true });
    });

    expect((await screen.findByRole('alert')).textContent).toContain(
      'Part of the board could not be read.',
    );
    expect(screen.getByRole('button', { name: 'Reload' })).toBeDefined();
  });

  it('shows the inspector while the engine has one, its presses through the engine', async () => {
    const engine = await shown();

    expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    act(() => {
      engine.inspector.set({
        role: 0,
        count: 2,
        name: undefined,
        fill: 0,
        border: 1,
        dashed: false,
        textSize: 1,
        align: 0,
        shape: 0,
        color: 0,
        notes: false,
        texts: false,
        frames: false,
        bordered: true,
        strokes: false,
        strokeWidth: 1,
        strokeKind: 0,
        angle: 0,
        images: false,
        image: undefined,
        icons: false,
        portal: 0,
        layout: 0,
        outline: 0,
        rectangles: true,
        opacity: 0,
      });
    });

    act(() => {
      engine.shell.set({ hasSelection: true });
    });
    expect(await screen.findByRole('complementary', { name: 'Inspector' })).toBeDefined();
    // The selection's tab shown, in place of Home
    expect(screen.getByRole('tab', { name: 'Shape' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Fill yellow' }));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate (Ctrl+D)' }));
    fireEvent.click(screen.getByRole('button', { name: 'Delete (Del)' }));

    expect(engine.edit).toHaveBeenCalledWith('fill', 4);
    expect(engine.duplicate).toHaveBeenCalledOnce();
    expect(engine.removeSelected).toHaveBeenCalledOnce();
    expect(engine.focus).toHaveBeenCalledTimes(3);

    act(() => {
      engine.inspector.set(undefined);
    });

    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    });
    // No selection, no selection tab: Home again
    expect(screen.queryByRole('tab', { name: 'Shape' })).toBeNull();
    expect(screen.getByRole('tab', { name: 'Home' }).getAttribute('aria-selected')).toBe('true');
  });
});
