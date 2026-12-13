// The selection's box on the screen (docs/specs/whiteboard-shell.md, Key functionality 5 and
// Technical requirements): what the selection's bar is placed by. The box on the board is found
// again only when the selection, its bricks or the tool change; a view that pans or zooms only
// carries it to the screen, four multiplications. The store notifies its listeners only when the
// screen box changed, writing into the same object, so the bar follows the view by moving its
// own element (no React render, no allocation per frame) and React re-renders only when the box
// is shown or hidden.
import type { View, Viewport } from './camera.js';
import type { Rect } from './rect.js';

/**
 * ScreenBox
 *
 * Usage:  the selection's box in CSS pixels from the board's top-left corner, and the board's
 *         size, so a bar placed by it stays inside the board; `shown` false when there is no box
 *         to place a bar by (nothing selected, a gesture under way, another tool).
 */
export interface ScreenBox {
  shown: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  boardWidth: number;
  boardHeight: number;
}

/**
 * SelectionBoxStore
 *
 * Usage:  `get()` the box (the same object, written in place), `subscribe(listener)` to be told
 *         when it changed; `version()` a number that changes with it, `shown()` whether it is,
 *         for useSyncExternalStore. The engine calls `setBoard` when the selection's box on the
 *         board changes and `place` when the view does.
 */
export class SelectionBoxStore {
  private readonly box: ScreenBox = {
    shown: false,
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    boardWidth: 0,
    boardHeight: 0,
  };
  private board: Rect | undefined;
  private count = 0;
  private readonly listeners = new Set<() => void>();

  readonly get = (): Readonly<ScreenBox> => this.box;

  readonly version = (): number => this.count;

  readonly shown = (): boolean => this.box.shown;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  };

  /**
   * setBoard
   *
   * Args:    board: the selection's box on the board, undefined for none to show; view,
   *          viewport: the view now
   * Purpose: the box kept, and carried to the screen
   */
  setBoard(board: Rect | undefined, view: View, viewport: Viewport): void {
    this.board = board;
    this.place(view, viewport);
  }

  /**
   * place
   *
   * Args:    view, viewport: the view now
   * Purpose: the box on the board carried to the screen, the listeners told when it moved
   */
  place(view: View, viewport: Viewport): void {
    const board = this.board;
    const box = this.box;
    const shown = board !== undefined;
    // As boardToScreen places a point, without making one
    const x = shown ? (board.minX - view.centerX) * view.scale + viewport.width / 2 : 0;
    const y = shown ? (board.minY - view.centerY) * view.scale + viewport.height / 2 : 0;
    const width = shown ? (board.maxX - board.minX) * view.scale : 0;
    const height = shown ? (board.maxY - board.minY) * view.scale : 0;

    if (
      box.shown === shown &&
      box.x === x &&
      box.y === y &&
      box.width === width &&
      box.height === height &&
      box.boardWidth === viewport.width &&
      box.boardHeight === viewport.height
    ) {
      return;
    }

    box.shown = shown;
    box.x = x;
    box.y = y;
    box.width = width;
    box.height = height;
    box.boardWidth = viewport.width;
    box.boardHeight = viewport.height;
    this.count += 1;

    for (const listener of this.listeners) {
      listener();
    }
  }
}

/**
 * BoxSource
 *
 * Usage:  what selectionBounds reads of a member: a brick's box turned (rotation.ts turnedBox),
 *         an arrow's route as x, y pairs; undefined for neither.
 */
export interface BoxSource {
  brickBox: (key: string) => Rect | undefined;
  arrowRoute: (key: string) => { route: Float64Array; count: number } | undefined;
}

/**
 * selectionBounds
 *
 * Args:    keys: the selection's bricks and arrows; source: their boxes and routes
 * Returns: the board rectangle holding them all, undefined when none is on the page
 */
export function selectionBounds(keys: Iterable<string>, source: BoxSource): Rect | undefined {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const key of keys) {
    const box = source.brickBox(key);

    if (box) {
      minX = Math.min(minX, box.minX);
      minY = Math.min(minY, box.minY);
      maxX = Math.max(maxX, box.maxX);
      maxY = Math.max(maxY, box.maxY);
      continue;
    }

    const arrow = source.arrowRoute(key);

    for (let i = 0; arrow && i < arrow.count; i++) {
      const x = arrow.route[i * 2] ?? 0;
      const y = arrow.route[i * 2 + 1] ?? 0;
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
  }

  return minX <= maxX ? { minX, minY, maxX, maxY } : undefined;
}
