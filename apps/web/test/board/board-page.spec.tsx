// @vitest-environment jsdom
// The page's states (criterion 9 of docs/specs/whiteboard-engine.md, criterion 8 of
// engine-optimisation.md), the API and the engine faked: nothing over the board while its
// description loads, the API failing and its retry, no board, a browser without WebGL 2, then
// the board shown, its stats with ?stats, stopped when the page goes; the shell around it
// (notebook.md): the title and the saving's state, the ribbon's tools and commands and the zoom
// driving the engine, an empty board's hint; the inspector (inspector.md) shown from the engine's
// store as the ribbon's selection tab.
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { BoardDescription } from '../../src/api/client.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import type { BoardEngine } from '../../src/board/board-engine.js';
import { History } from '../../src/board/history.js';
import { InspectorStore } from '../../src/board/inspector-state.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Pencil } from '../../src/board/pencil.js';
import { Selection } from '../../src/board/selection.js';
import { ShellStore } from '../../src/board/shell-store.js';
import { BoardPage, type BoardPageDependencies } from '../../src/board/board-page.js';

// A board of 3 squares in one chunk
const BOARD: BoardDescription = {
  title: 'Untitled board',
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
};

function fakeEngine(): BoardEngine {
  const layer = new LiveLayer();
  const editor = new BoardEditor(layer, () => new Promise(() => undefined));

  return {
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
      path: [],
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
    stack: vi.fn(),
    stackable: vi.fn(() => ({ front: false, forward: false, backward: false, back: false })),
    group: vi.fn(),
    ungroup: vi.fn(),
    toggleLock: vi.fn(),
    removeSelected: vi.fn(),
    undo: vi.fn(),
    redo: vi.fn(),
    copy: vi.fn(),
    cut: vi.fn(),
    paste: vi.fn(),
    originalProportions: vi.fn(),
    openLibrary: vi.fn(),
    closeLibrary: vi.fn(),
    placeIcon: vi.fn(),
    replaceIcon: vi.fn(),
    portalAction: vi.fn(),
    focus: vi.fn(),
    goTo: vi.fn(),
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

  it('shows the title, as the page’s too, and the saving’s state as it changes', async () => {
    const engine = await shown();

    expect(screen.getByRole('button', { name: 'Architecture du paiement' })).toBeDefined();
    expect(document.title).toBe('Architecture du paiement');
    expect(screen.getByText('Saved')).toBeDefined();

    act(() => {
      engine.shell.set({ save: 'offline', title: 'Flux' });
    });

    expect(await screen.findByText('Offline')).toBeDefined();
    expect(document.title).toBe('Flux');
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

    fireEvent.click(screen.getByRole('tab', { name: 'View' }));
    expect(screen.queryByRole('button', { name: 'Rectangle (R)' })).toBeNull();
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

    expect(screen.queryByText(/The board is empty/)).toBeNull();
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

    expect(await screen.findByRole('heading', { name: '2 bricks' })).toBeDefined();
    // The selection's tab shown, in place of Home
    expect(screen.getByRole('tab', { name: 'Shape' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Fill' }));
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
