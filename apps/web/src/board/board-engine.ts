// The engine assembled: the board drawn in a host element, the view held and changed by the
// controls within the zoom limits, kept on its centre when the host is resized.
import { attachControls } from './board-controls.js';
import type { BoardEditor } from './board-editor.js';
import { BoardRenderer, type RenderStats } from './board-renderer.js';
import { fitView, pan, zoomAt, zoomLimits, type View, type Viewport } from './camera.js';
import type { BoardDescription } from '../api/client.js';

/**
 * BoardEngine
 *
 * Usage:  what startBoard gives back while the board is shown.
 * Fields:
 *   - view:  the view now
 *   - stats:  what the last frame drew
 *   - editor: the editing API (docs/specs/live-layer.md)
 *   - stop:   removes the controls and the canvas, frees the GPU
 */
export interface BoardEngine {
  readonly view: View;
  readonly stats: RenderStats;
  readonly editor: BoardEditor;
  stop: () => void;
}

/**
 * startBoard
 *
 * Args:    host: the element the board fills; board: the board's description
 * Returns: the running engine, the whole board in view; rejects when the browser cannot draw it
 * (no WebGL)
 */
export async function startBoard(host: HTMLElement, board: BoardDescription): Promise<BoardEngine> {
  let limits = zoomLimits(board.bounds, { width: 1, height: 1 });
  let view: View = { centerX: 0, centerY: 0, scale: 1 };

  const onResize = (viewport: Viewport): void => {
    // The view keeps its centre and its zoom, within the limits of the new size
    limits = zoomLimits(board.bounds, viewport);
    setView({ ...view, scale: Math.min(Math.max(view.scale, limits.minScale), limits.maxScale) });
  };

  const renderer = await BoardRenderer.create(host, board, onResize);

  const setView = (next: View): void => {
    view = next;
    renderer.setView(view);
  };

  limits = zoomLimits(board.bounds, renderer.viewport);
  setView(fitView(board.bounds, renderer.viewport));

  const detach = attachControls(renderer.canvas, {
    pan: (dx, dy) => {
      setView(pan(view, dx, dy));
    },
    zoom: (point, factor) => {
      setView(zoomAt(view, renderer.viewport, point, factor, limits));
    },
  });

  return {
    get view() {
      return view;
    },
    stats: renderer.stats,
    editor: renderer.editor,
    stop: () => {
      detach();
      renderer.destroy();
    },
  };
}
