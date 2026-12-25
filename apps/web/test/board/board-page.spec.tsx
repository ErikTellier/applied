// @vitest-environment jsdom
// The page's states (criterion 9 of docs/specs/whiteboard-engine.md, criterion 8 of
// engine-optimisation.md), the API and the engine faked: nothing over the board while its
// description loads, the API failing and its retry, no board, a browser without WebGL 2, then
// the board shown, its stats with ?stats, stopped when the page goes; the shell around it
// (whiteboard-shell.md): the project's name and the saving's state in the page tree, the tree's
// folders and pages, the top bar and its keys, the dock's tools, Ctrl+K's palette, the tool's bar,
// the zoom menu, all driving the engine; an empty board's hint; the inspector panel, the page's or
// the selection's, shown from the engine's stores.
import { StatsOverlay } from '../../src/board/stats-overlay.js';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { STROKE_PEN } from '@applied/contracts/stroke';
import type { BoardDescription } from '../../src/api/client.js';
import type { Notebook } from '../../src/api/notebook.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import type { BoardEngine } from '../../src/board/board-engine.js';

// The bars follow a real board: the end-to-end tests have them
vi.mock('../../src/ui/screens/screen-bars.js', () => ({ ScreenBars: () => null }));
const PLAY_STATE = { playing: false, moved: false, canBack: false };
import { History } from '../../src/board/history.js';
import { BlockDesk } from '../../src/board/blocks.js';
import { InspectorStore } from '../../src/board/inspector-state.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Pencil } from '../../src/board/pencil.js';
import { Selection } from '../../src/board/selection.js';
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
    region: id === 1 ? 0 : id,
    view: null,
  };
}

function fakeEngine(): BoardEngine {
  const layer = new LiveLayer();
  const editor = new BoardEditor(layer, () => new Promise(() => undefined));

  return {
    cells: undefined,
    database: undefined,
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
      loadedObjects: 0,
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
      frames: 0,
      asleep: false,
    },
    editor,
    selection: new Selection(layer, editor),
    pencil: new Pencil(),
    toolSettings: new ToolSettingsStore(),
    setToolSetting: vi.fn(),
    tryColour: vi.fn(),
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
      hidden: 0,
      saves: 0,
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
    editEach: vi.fn(),
    objectLink: () => undefined,
    copyLook: vi.fn(() => false),
    pasteLook: vi.fn(),
    lookHeld: vi.fn(() => false),
    toggleRulers: vi.fn(),
    restyle: vi.fn(),
    cropPicture: vi.fn(),
    editPainted: vi.fn(),
    duplicate: vi.fn(),
    showBlock: vi.fn(),
    prefabs: {
      state: { list: undefined, info: undefined, placing: undefined, notice: undefined },
      subscribe: vi.fn(() => () => undefined),
      startPlacing: vi.fn(),
      make: vi.fn(() => Promise.resolve()),
    } as unknown as BoardEngine['prefabs'],
    stack: vi.fn(),
    stackable: vi.fn(() => ({ front: false, forward: false, backward: false, back: false })),
    group: vi.fn(),
    ungroup: vi.fn(),
    toggleLock: vi.fn(),
    toggleHide: vi.fn(),
    selectLayer: vi.fn(),
    showHidden: vi.fn(),
    lockedOut: vi.fn(() => false),
    reach: vi.fn(() => Promise.resolve(false)),
    onObjects: vi.fn(() => () => undefined),
    pageBounds: vi.fn(() => undefined),
    align: vi.fn(),
    distribute: vi.fn(),
    tidy: vi.fn(() => Promise.resolve()),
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
    fillWithPicture: vi.fn(),
    originalProportions: vi.fn(),
    applyTextStyle: vi.fn(),
    openLibrary: vi.fn(),
    addTable: vi.fn(),
    closeLibrary: vi.fn(),
    placeIcon: vi.fn(),
    replaceIcon: vi.fn(),
    portalAction: vi.fn(),
    notebook: {
      openPage: vi.fn(),
      replace: vi.fn(() => Promise.resolve(0)),
      addCard: vi.fn(),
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
      setSettings: vi.fn(),
      deletePage: vi.fn(),
      moveLines: vi.fn(() => Promise.resolve(true)),
      arrange: vi.fn(),
    },
    variables: {
      selectionColours: vi.fn(() => []),
      pageColours: vi.fn(() => Promise.resolve([])),
      live: vi.fn(),
      apply: vi.fn(),
      replaceWith: vi.fn(),
      makeVariable: vi.fn(),
      makeStyle: vi.fn(),
      selectUsing: vi.fn(),
      save: vi.fn(() => Promise.resolve()),
      link: vi.fn(),
      links: vi.fn(() => Promise.resolve(new Map())),
    },
    lines: {
      save: vi.fn(() => Promise.resolve([])),
      trial: vi.fn(() => Promise.resolve(new Map())),
    },
    play: {
      // The same state at every read, as the store's snapshot must be
      get: () => PLAY_STATE,
      now: () => undefined,
      subscribe: () => () => undefined,
      start: vi.fn(),
      stop: vi.fn(),
      restart: vi.fn(),
      back: vi.fn(),
      setLink: vi.fn(),
      setFirst: vi.fn(),
    } as unknown as BoardEngine['play'],
    screens: {} as BoardEngine['screens'],
    blocks: new BlockDesk({
      page: () => 1,
      fieldsOf: () => undefined,
      idOf: () => undefined,
      pending: () => 0,
      keep: () => ({ ready: Promise.resolve(), free: vi.fn() }),
      resolve: (key) => key,
      show: vi.fn(),
      record: vi.fn(),
      madeLast: () => false,
      remove: vi.fn(),
      write: vi.fn(),
      labelOf: () => undefined,
      label: vi.fn(),
      beside: () => undefined,
      reveal: vi.fn(),
      draw: () => undefined,
      drawAt: () => undefined,
      drawBoxes: () => undefined,
      erase: vi.fn(),
      redraw: () => undefined,
      constantsPage: () => Promise.resolve({ id: 1, title: 'Variables' }),
      forget: vi.fn(),
      select: vi.fn(),
      endsOf: () => undefined,
      arriving: () => [],
      inView: () => [],
      hold: vi.fn(),
      release: vi.fn(),
      refresh: vi.fn(),
      at: () => undefined,
      selected: () => [],
      go: vi.fn(),
      saveLine: () => Promise.resolve(),
      notice: vi.fn(),
      close: vi.fn(),
      open: vi.fn(),
      remake: () => undefined,
      lastStep: () => undefined,
    }),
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

// jsdom scrolls nothing: the palette keeps its current entry in sight
Element.prototype.scrollIntoView = () => undefined;

// The parts the page loads on first use, loaded before the tests: on a busy PC the first import of
// one takes longer than the second a `findBy` waits for it to be shown
beforeAll(async () => {
  await Promise.all([
    import('../../src/ui/shell/inspector-panel.js'),
    import('../../src/ui/inspector/page-settings.js'),
    import('../../src/ui/shell/command-palette.js'),
    import('../../src/ui/shell/command-list.js'),
    import('../../src/ui/shell/tool-bar.js'),
    import('../../src/ui/shell/everything.js'),
    import('../../src/ui/shell/tree-search.js'),
    import('../../src/ui/shell/layers.js'),
    import('../../src/ui/shell/shortcuts-list.js'),
    import('../../src/ui/object-bar/object-bar.js'),
    import('../../src/ui/inspector/colours-section.js'),
    import('../../src/ui/colour-picker.js'),
    import('../../src/ui/zoom-menu-card.js'),
    import('../../src/ui/new-project.js'),
    import('../../src/ui/shell/context-menu.js'),
    import('../../src/ui/shell/project-menu-list.js'),
  ]);
}, 60_000);

beforeEach(() => {
  // The inspector's being shown is remembered: each test starts with it shown
  window.localStorage.setItem('applied.panel', 'shown');
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

afterAll(() => {
  vi.unstubAllGlobals();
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

  it('shows the stats only when it is given them', async () => {
    const { unmount } = render(<BoardPage dependencies={dependencies()} />);
    await waitFor(() => {
      expect(screen.queryByRole('status')).toBeNull();
    });
    expect(screen.queryByTestId('stats')).toBeNull();
    unmount();

    render(<BoardPage dependencies={dependencies()} Stats={StatsOverlay} />);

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

describe('BoardPage, the shell (whiteboard-shell.md)', () => {
  // The page shown on a fake engine, once ready. Its stores' changes are awaited (findBy): under
  // load, a change may come before React has subscribed to the store
  async function shown(engine = fakeEngine()) {
    render(
      <BoardPage dependencies={dependencies({ startBoard: () => Promise.resolve(engine) })} />,
    );
    await screen.findByRole('button', { name: 'Select (V)' });
    return engine;
  }

  const tree = () => within(screen.getByRole('navigation', { name: 'Notebook' }));
  const topBar = () => within(screen.getByRole('banner'));

  it("shows the project in the tree's header, the page in the path and the window's title, and the saving's state", async () => {
    const engine = await shown();

    expect(tree().getByRole('button', { name: 'Project Architecture du paiement' })).toBeDefined();
    // No title over the board: the page is named by the path, the tree and the window's title
    expect(screen.queryByRole('heading', { level: 1 })).toBeNull();
    expect(screen.getByRole('navigation', { name: 'Path' }).textContent).toBe('Notes/Geometry');
    expect(document.title).toBe('Geometry – Architecture du paiement');
    expect(tree().getByText('Saved')).toBeDefined();

    act(() => {
      engine.shell.set({ save: 'offline', title: 'Flux', page: 2 });
    });

    expect(await tree().findByText('Offline')).toBeDefined();
    expect(tree().getByRole('button', { name: 'Project Flux' })).toBeDefined();
    expect(document.title).toBe('Welds – Flux');

    // A subpage's path names the page above it, which opens from its crumb
    const path = screen.getByRole('navigation', { name: 'Path' });
    expect(path.textContent).toBe('Notes/Geometry/Welds');
    fireEvent.click(within(path).getByRole('button', { name: 'Geometry' }));
    expect(engine.notebook.openPage).toHaveBeenCalledWith(1);
  });

  it('renames the project from its menu and the page from its row in the tree', async () => {
    const engine = await shown();

    fireEvent.click(tree().getByRole('button', { name: 'Project Architecture du paiement' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Rename project' }));
    const project = screen.getByRole('textbox', { name: 'Project name' });
    fireEvent.change(project, { target: { value: 'Flux' } });
    fireEvent.keyDown(project, { key: 'Enter' });
    expect(engine.rename).toHaveBeenCalledWith('Flux');

    fireEvent.doubleClick(
      within(screen.getByRole('list', { name: 'Pages' })).getByRole('button', { name: 'Geometry' }),
    );
    const title = screen.getByRole('textbox', { name: 'Page title' });
    fireEvent.change(title, { target: { value: 'Shapes' } });
    fireEvent.keyDown(title, { key: 'Enter' });
    expect(engine.notebook.renamePage).toHaveBeenCalledWith(1, 'Shapes');
  });

  it('lists the folders and their pages in one tree, indented, and opens them', async () => {
    const engine = await shown();
    const pages = screen.getByRole('list', { name: 'Pages' });
    const levels = [...pages.querySelectorAll('li[aria-level]')].map(
      (row) =>
        `${row.getAttribute('aria-level') ?? ''} ${row.querySelector('.page-tree-name')?.textContent ?? ''}`,
    );

    // The sections are the folders, each with its pages under it, the subpage a level deeper
    expect(levels).toEqual(['1 Notes', '2 Geometry', '3 Welds', '1 Plans', '2 Floor']);
    expect(pages.querySelector('[aria-current="page"]')?.textContent).toContain('Geometry');

    fireEvent.click(within(pages).getByRole('button', { name: 'Welds' }));
    expect(engine.notebook.openPage).toHaveBeenCalledWith(2);
    fireEvent.click(within(pages).getByRole('button', { name: 'Floor' }));
    expect(engine.notebook.openPage).toHaveBeenCalledWith(3);

    // A folder's name folds it, its pages out of the tree
    fireEvent.click(within(pages).getByRole('button', { name: 'Plans' }));
    expect(within(pages).queryByRole('button', { name: 'Floor' })).toBeNull();

    fireEvent.click(within(pages).getByRole('button', { name: 'New whiteboard in Notes' }));
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1, undefined);
    fireEvent.click(tree().getByRole('button', { name: 'New page' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Folder' }));
    expect(engine.notebook.addSection).toHaveBeenCalled();
  });

  it('renames, recolours and deletes from the tree, a folder after a confirmation', async () => {
    const engine = await shown();
    const pages = () => within(screen.getByRole('list', { name: 'Pages' }));

    fireEvent.doubleClick(pages().getByRole('button', { name: 'Welds' }));
    const field = screen.getByRole('textbox', { name: 'Page title' });
    fireEvent.change(field, { target: { value: 'Seams' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(engine.notebook.renamePage).toHaveBeenCalledWith(2, 'Seams');

    fireEvent.click(pages().getByRole('button', { name: 'More for folder Plans' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Colour Red' }));
    expect(engine.notebook.recolourSection).toHaveBeenCalledWith(2, 6);

    fireEvent.click(pages().getByRole('button', { name: 'More for folder Plans' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete folder…' }));
    expect(engine.notebook.deleteSection).not.toHaveBeenCalled();
    expect(screen.getByText(/Delete “Plans” and its 1 page\?/)).toBeDefined();
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
    expect(engine.notebook.deleteSection).toHaveBeenCalledWith(2);

    fireEvent.contextMenu(pages().getByRole('button', { name: 'Geometry' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New subpage' }));
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1, 1);

    fireEvent.contextMenu(pages().getByRole('button', { name: 'Floor' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Delete page' }));
    expect(engine.notebook.deletePage).toHaveBeenCalledWith(3);
  });

  it('has the tree, Back and Undo in the top bar; Alt+Left, Alt+Right, Ctrl+Alt+N and Ctrl+Shift+\\', async () => {
    const engine = await shown();
    const back = topBar().getByRole('button', { name: 'Back (Alt+Left)' });

    expect(back.hasAttribute('disabled')).toBe(true);
    expect(topBar().queryByRole('button', { name: /^(Forward|Redo|Play|Advanced)/u })).toBeNull();
    act(() => {
      engine.shell.set({ canBack: true, canForward: true });
    });
    await waitFor(() => {
      expect(back.hasAttribute('disabled')).toBe(false);
    });
    fireEvent.click(back);
    expect(engine.notebook.back).toHaveBeenCalledOnce();
    fireEvent.click(topBar().getByRole('button', { name: 'Undo (Ctrl+Z)' }));
    expect(engine.undo).toHaveBeenCalledOnce();

    fireEvent.keyDown(window, { key: 'ArrowLeft', altKey: true });
    expect(engine.notebook.back).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(window, { key: 'ArrowRight', altKey: true });
    expect(engine.notebook.forward).toHaveBeenCalledOnce();
    fireEvent.keyDown(window, { key: 'n', code: 'KeyN', ctrlKey: true, altKey: true });
    expect(engine.notebook.addPage).toHaveBeenCalledWith(1, 1);

    // The tree's button is in its own header, and in the top bar only while the tree is hidden
    const show = { name: 'Show the tree (Ctrl+Shift+\\)' };
    expect(topBar().queryByRole('button', show)).toBeNull();
    fireEvent.keyDown(window, { key: '|', code: 'Backslash', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
    fireEvent.click(topBar().getByRole('button', show));
    expect(screen.getByRole('navigation', { name: 'Notebook' })).toBeDefined();
    fireEvent.click(tree().getByRole('button', { name: 'Hide the tree (Ctrl+Shift+\\)' }));
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
  });

  it('chooses a tool from the dock through the engine, giving the keyboard back to the board', async () => {
    const engine = await shown();

    expect(screen.getByRole('button', { name: 'Select (V)' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Shape (R, O, D)' }));

    expect(engine.setTool).toHaveBeenCalledWith('rectangle');
    expect(engine.focus).toHaveBeenCalledOnce();

    fireEvent.click(screen.getByRole('button', { name: 'Note (N)' }));
    expect(engine.setTool).toHaveBeenCalledWith('note');
    expect(engine.focus).toHaveBeenCalledTimes(2);

    act(() => {
      engine.shell.set({ tool: 'note' });
    });
    expect(
      (await screen.findByRole('button', { name: 'Note (N)', pressed: true })).getAttribute(
        'aria-pressed',
      ),
    ).toBe('true');
  });

  it('opens the palette on Ctrl+K, and runs a command through the engine', async () => {
    const engine = await shown();

    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();
    fireEvent.keyDown(window, { key: 'k', code: 'KeyK', ctrlKey: true });
    const field = await screen.findByRole('combobox', { name: 'Search pages, texts and commands' });
    fireEvent.change(field, { target: { value: 'zoom to fit' } });
    fireEvent.keyDown(field, { key: 'Enter' });

    expect(engine.fitAll).toHaveBeenCalledOnce();
    expect(engine.focus).toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();
  });

  it("opens the tree's search on Ctrl+F and its button, the tree shown first", async () => {
    const engine = await shown();
    const field = { name: 'Search the pages and their objects' };

    fireEvent.keyDown(window, { key: '|', code: 'Backslash', ctrlKey: true, shiftKey: true });
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
    fireEvent.keyDown(window, { key: 'f', code: 'KeyF', ctrlKey: true });
    const input = await tree().findByRole('combobox', field);
    expect(document.activeElement).toBe(input);
    expect(screen.queryByRole('dialog', { name: 'Command palette' })).toBeNull();

    // Escape gives the pages and the keyboard back
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(tree().queryByRole('combobox', field)).toBeNull();
    expect(engine.focus).toHaveBeenCalled();

    fireEvent.click(tree().getByRole('button', { name: 'Search' }));
    expect(await tree().findByRole('combobox', field)).toBeDefined();
  });

  it("shows the Pencil's pens in the tool's bar while it is on, a pen kept through the engine", async () => {
    const engine = await shown();

    expect(screen.queryByRole('button', { name: 'Red pen' })).toBeNull();
    act(() => {
      engine.shell.set({ tool: 'pencil' });
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Red pen' }));

    expect(vi.mocked(engine.setToolSetting).mock.calls).toEqual([
      ['draw', 'kind', STROKE_PEN],
      ['draw', 'color', 6],
    ]);
    expect(engine.focus).toHaveBeenCalledOnce();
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

  it('hides the tree, the top bar, the dock and the inspector while the interface is hidden', async () => {
    const engine = await shown();

    expect(screen.getByRole('navigation', { name: 'Notebook' })).toBeDefined();
    expect(await screen.findByRole('complementary', { name: 'Inspector' })).toBeDefined();
    act(() => {
      engine.shell.set({ uiHidden: true });
    });

    expect(screen.queryByRole('button', { name: 'Select (V)' })).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Notebook' })).toBeNull();
    expect(screen.queryByRole('banner')).toBeNull();
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    expect(screen.queryByText('Architecture du paiement')).toBeNull();
    expect(screen.getByRole('button', { name: 'Zoom 50%, menu' })).toBeDefined();
  });

  it('shows the hint of an empty board until a brick exists', async () => {
    const engine = await shown();

    expect(screen.queryByText(/An empty whiteboard/)).toBeNull();
    act(() => {
      engine.shell.set({ empty: true });
    });

    expect(
      await screen.findByText(/^An empty whiteboard\. Click anywhere and write/),
    ).toBeDefined();
    act(() => {
      engine.shell.set({ empty: false });
    });
    await waitFor(() => {
      expect(screen.queryByText(/An empty whiteboard/)).toBeNull();
    });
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

  it('shows the inspector, Ctrl+I toggling it: the page, else the selection, its presses through the engine', async () => {
    const engine = await shown();
    const aside = async () =>
      within(await screen.findByRole('complementary', { name: 'Inspector' }));

    // Nothing selected: the page shown
    expect((await aside()).getByRole('heading', { level: 2 }).textContent).toBe('Geometry');
    expect((await aside()).getByText('Select something to see its properties here.')).toBeDefined();

    act(() => {
      engine.inspector.set({
        count: 2,
        name: undefined,
        fill: 0,
        border: 1,
        borderWidth: 1.5,
        dashed: false,
        textSize: 1,
        textPx: 14,
        fontFamily: 0,
        fontWeight: 0,
        lineHeight: 0,
        align: 0,
        shape: 0,
        color: 0,
        strokeColor: 0,
        textColor: 0,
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
        cards: false,
        portal: 0,
        layout: 0,
        layoutMore: '',
        styleMore: '',
        radius: 8,
        slant: 0,
        points: 0,
        rectangles: true,
        rounded: true,
        form: 0,
        boxes: true,
        opacity: 100,
        x: 0,
        y: 0,
        width: 120,
        height: 60,
        ratio: false,
        autoWidth: false,
      });
      engine.shell.set({ hasSelection: true });
    });

    await waitFor(() => {
      expect(screen.getByRole('complementary', { name: 'Inspector' }).textContent).toContain(
        '2 objects',
      );
    });
    const panel = await aside();
    fireEvent.click(
      within(panel.getByRole('region', { name: 'Fill' })).getByRole('button', {
        name: 'Fill yellow',
      }),
    );
    fireEvent.click(
      within(panel.getByRole('group', { name: 'Arrange' })).getByRole('button', {
        name: 'Delete (Del)',
      }),
    );

    expect(engine.edit).toHaveBeenCalledWith('fill', 4);
    expect(engine.removeSelected).toHaveBeenCalledOnce();
    expect(engine.focus).toHaveBeenCalledTimes(2);

    // Ctrl+I hides it, and shows it again, remembered
    fireEvent.keyDown(window, { key: 'i', code: 'KeyI', ctrlKey: true });
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    expect(window.localStorage.getItem('applied.panel')).toBe('hidden');
    fireEvent.click(topBar().getByRole('button', { name: 'Show the inspector (Ctrl+I)' }));
    expect(await screen.findByRole('complementary', { name: 'Inspector' })).toBeDefined();

    act(() => {
      engine.inspector.set(undefined);
    });

    await waitFor(() => {
      expect(
        within(screen.getByRole('complementary', { name: 'Inspector' })).getByRole('heading', {
          level: 2,
        }).textContent,
      ).toBe('Geometry');
    });
  });

  it('opens Insert in the inspector from Everything else, a hidden inspector shown for it and hidden again on back', async () => {
    // The inspector hidden, as it is at first
    window.localStorage.removeItem('applied.panel');
    const engine = await shown();
    engine.openLibrary = vi.fn(() => {
      engine.shell.set({ library: 'add' });
    });
    engine.closeLibrary = vi.fn(() => {
      engine.shell.set({ library: 'closed' });
    });
    expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Everything else (/)' }));
    fireEvent.click(await screen.findByRole('button', { name: /^Icon/u }));
    expect(engine.openLibrary).toHaveBeenCalledWith('add');
    const aside = await screen.findByRole('complementary', { name: 'Inspector' });
    expect(within(aside).getByRole('region', { name: 'Insert' })).toBeDefined();
    expect(within(aside).getByRole('tab', { name: 'Icons' })).toBeDefined();

    // ← back: Insert closed, the inspector hidden again, its being hidden still remembered
    fireEvent.click(within(aside).getByRole('button', { name: 'Back to the selection' }));
    expect(engine.closeLibrary).toHaveBeenCalledOnce();
    expect(engine.focus).toHaveBeenCalled();
    await waitFor(() => {
      expect(screen.queryByRole('complementary', { name: 'Inspector' })).toBeNull();
    });
    expect(window.localStorage.getItem('applied.panel')).toBe('hidden');
  });

  it('shows Insert in a shown inspector, then the page again once it closes', async () => {
    const engine = await shown();
    act(() => {
      engine.shell.set({ library: 'replace' });
    });
    // The aside is drawn again for Insert: looked for once it is there
    const insert = await screen.findByRole('region', { name: 'Replace icon' });
    expect(insert.closest('aside')?.getAttribute('aria-label')).toBe('Inspector');

    act(() => {
      engine.shell.set({ library: 'closed' });
    });
    await waitFor(() => {
      expect(
        within(screen.getByRole('complementary', { name: 'Inspector' })).getByRole('heading', {
          level: 2,
        }).textContent,
      ).toBe('Geometry');
    });
  });
});
