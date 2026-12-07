// @vitest-environment jsdom
// The page's states (criterion 9 of docs/specs/whiteboard-engine.md, criterion 8 of
// engine-optimisation.md), the API and the engine faked: nothing over the board while its
// description loads, the API failing and its retry, an empty board, a browser without WebGL 2,
// then the board shown, its stats with ?stats, stopped when the page goes.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { BoardDescription } from '../../src/api/client.js';
import { BoardEditor } from '../../src/board/board-editor.js';
import type { BoardEngine } from '../../src/board/board-engine.js';
import { LiveLayer } from '../../src/board/live-layer.js';
import { Selection } from '../../src/board/selection.js';
import { BoardPage, type BoardPageDependencies } from '../../src/board/board-page.js';

// A board of 3 squares in one chunk
const BOARD: BoardDescription = {
  version: 1,
  seq: 0,
  baked: 0,
  count: 3,
  bounds: { minX: 0, minY: 0, maxX: 100, maxY: 100 },
  chunks: [{ cx: 0, cy: 0, count: 3, rev: 0 }],
  preview: { cx: 0, cy: 0, columns: 2, rows: 2, rev: 0 },
  live: [],
};

function fakeEngine(): BoardEngine {
  const layer = new LiveLayer(3);
  const editor = new BoardEditor(layer, () => new Promise(() => undefined));

  return {
    view: { centerX: 10, centerY: 20, scale: 0.5 },
    stats: {
      mode: 'squares',
      drawnSquares: 3,
      drawnTexts: 2,
      totalSquares: 3,
      loadedChunks: 1,
      totalChunks: 1,
      drawnTiles: 0,
      drawCalls: 1,
      gpuBytes: 2 * 1024 * 1024,
      liveBricks: 0,
      pendingChanges: 0,
    },
    editor,
    selection: new Selection(layer, editor),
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

    expect(await screen.findByText("Le tableau n'a pas pu être chargé")).toBeDefined();
    fireEvent.click(screen.getByRole('button', { name: 'Réessayer' }));
    await waitFor(() => {
      expect(failing.startBoard).toHaveBeenCalledOnce();
    });
    expect(loadBoard).toHaveBeenCalledTimes(2);
    expect(screen.queryByText("Le tableau n'a pas pu être chargé")).toBeNull();
  });

  it('shows the empty state for a board of no square, without starting the engine', async () => {
    const empty = dependencies({ loadBoard: () => Promise.resolve(null) });

    render(<BoardPage dependencies={empty} />);

    expect(await screen.findByText('Le tableau est vide')).toBeDefined();
    expect(screen.getByText('pnpm seed --count 100000')).toBeDefined();
    expect(empty.startBoard).not.toHaveBeenCalled();
  });

  it('shows the WebGL message when the engine cannot start, WebGL 2 missing', async () => {
    const refused = dependencies({ startBoard: () => Promise.reject(new Error('no context')) });

    render(<BoardPage dependencies={refused} />);

    expect(await screen.findByText('Ce navigateur ne peut pas afficher le tableau')).toBeDefined();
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

    expect(await screen.findByText('Briques du tableau')).toBeDefined();
    expect(screen.getByText('10, 20')).toBeDefined();
    expect(screen.getByText('briques')).toBeDefined();
    expect(screen.getByText('1 / 1')).toBeDefined();
    expect(screen.getByText('2.0 Mo')).toBeDefined();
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
