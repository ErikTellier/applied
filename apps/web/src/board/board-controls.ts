// The board's mouse and trackpad controls (docs/specs/whiteboard-engine.md, functionality 3 and
// 4): dragging with the left or middle button moves the view, the wheel and a trackpad pinch
// zoom toward the pointer. They only report what the person did; the owner of the view applies
// it.
import type { Point } from './camera.js';

// How much one pixel of wheel scrolls zooms: 100 px of wheel, a factor of e^0.2 ≈ 1.22
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// A trackpad pinch arrives as a wheel with ctrlKey and small deltas: it zooms faster per pixel
const PINCH_ZOOM_PER_PIXEL = 0.01;

// What one line and one page of wheel are worth in pixels (Firefox reports lines)
const PIXELS_PER_LINE = 16;
const PIXELS_PER_PAGE = 800;

// The buttons that drag: left and middle
const DRAG_BUTTONS = new Set([0, 1]);

/**
 * ControlHandlers
 *
 * Usage:  what the controls report.
 * Fields:
 *   - pan:  the pointer dragged the board by (dx, dy) screen pixels
 *   - zoom: zoom by `factor` (above 1 zooms in) toward `point`, in canvas pixels
 */
export interface ControlHandlers {
  pan: (dx: number, dy: number) => void;
  zoom: (point: Point, factor: number) => void;
}

/**
 * attachControls
 *
 * Args:    canvas: the board's canvas; handlers: what to call
 * Returns: the function that removes the controls
 */
export function attachControls(canvas: HTMLCanvasElement, handlers: ControlHandlers): () => void {
  let dragging: { id: number; x: number; y: number } | undefined;

  const onPointerDown = (event: PointerEvent): void => {
    if (!DRAG_BUTTONS.has(event.button) || dragging) {
      return;
    }

    // The middle button would start the browser's autoscroll
    event.preventDefault();
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };

    try {
      // The drag goes on when the pointer leaves the canvas
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // A pointer the browser does not know (a synthetic one, the benchmark's) cannot be
      // captured: the drag still works while it stays over the canvas
    }
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (dragging?.id !== event.pointerId) {
      return;
    }

    handlers.pan(event.clientX - dragging.x, event.clientY - dragging.y);
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (dragging?.id === event.pointerId) {
      dragging = undefined;
    }
  };

  const onWheel = (event: WheelEvent): void => {
    // The page never scrolls nor zooms itself over the board
    event.preventDefault();
    const rect = canvas.getBoundingClientRect();
    handlers.zoom(
      { x: event.clientX - rect.left, y: event.clientY - rect.top },
      wheelFactor(event),
    );
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('wheel', onWheel);
  };
}

/**
 * wheelFactor
 *
 * Args:    event: a wheel event (its deltaY, deltaMode and ctrlKey)
 * Returns: the zoom factor it asks for: above 1 when the wheel goes up (toward the screen), the
 * same for the same distance whatever unit the browser reports it in
 */
export function wheelFactor(event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  const unit =
    event.deltaMode === WheelEvent.DOM_DELTA_LINE
      ? PIXELS_PER_LINE
      : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
        ? PIXELS_PER_PAGE
        : 1;
  const perPixel = event.ctrlKey ? PINCH_ZOOM_PER_PIXEL : WHEEL_ZOOM_PER_PIXEL;

  return Math.exp(-event.deltaY * unit * perPixel);
}
