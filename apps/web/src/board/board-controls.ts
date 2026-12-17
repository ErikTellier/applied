// The board's mouse, trackpad and keyboard controls (docs/specs/selection.md, Key functionality 8
// to 10, replacing docs/specs/whiteboard-engine.md, functionality 3 and 4): the wheel and the
// trackpad's two fingers scroll the view, Ctrl and the wheel or a pinch zoom toward the pointer,
// Space and a left drag or a middle drag drag it, the left button alone too with the Hand tool
// (docs/specs/interface-shell.md); otherwise the left button, and the keys, go to the active
// tool. They only report what the person did; the engine applies it.
import type { Point } from './camera.js';
import { ICON_DRAG_TYPE } from './icon-set.js';
import { PAGE_DRAG_TYPE } from './notebook.js';

// How much one pixel of wheel zooms (with Ctrl): 100 px of wheel, a factor of e^0.2 ≈ 1.22
const WHEEL_ZOOM_PER_PIXEL = 0.002;

// A trackpad pinch arrives as a wheel with ctrlKey and small deltas: it zooms faster per pixel
const PINCH_ZOOM_PER_PIXEL = 0.01;

// A wheel with ctrlKey and a delta this large at least is a mouse's notch with Ctrl, not a pinch
const NOTCH_PX = 50;

// What one line and one page of wheel are worth in pixels (Firefox reports lines)
const PIXELS_PER_LINE = 16;
const PIXELS_PER_PAGE = 800;

const LEFT = 0;
const MIDDLE = 1;

/**
 * KeyInput
 *
 * Usage:  a key pressed on the board: its value (`event.key`), its place on the keyboard
 * (`event.code`, the same whatever the layout), and its modifiers (ctrl: Ctrl or ⌘).
 */
export interface KeyInput {
  key: string;
  code: string;
  shift: boolean;
  ctrl: boolean;
  alt?: boolean;
}

/**
 * ControlHandlers
 *
 * Usage:  what the controls report, points in canvas pixels.
 * Fields:
 *   - pan:     drag the board by (dx, dy) screen pixels
 *   - zoom:    zoom by `factor` (above 1 zooms in) toward `point`
 *   - leftPans: whether the left button drags the view (the Hand tool)
 *   - press:   the left button pressed (no Space held, no Hand tool), with Shift or not, the
 *              pen's ink there (its pressure and time, docs/specs/pencil.md), and Ctrl or not
 *              (the deepest object taken, docs/specs/variables-and-prefabs.md, item 1)
 *   - move:    the pointer moved over the board, or while the left button is held, with Shift
 *              and Alt or not; again at the last place when Alt or Ctrl is pressed or released
 *              (docs/specs/snap-guides.md; Ctrl suspends the snap, Alt copies a drag and shows
 *              distances, docs/specs/variables-and-prefabs.md, items 5 and 6); while it is
 *              held, every point the browser saw since the last move (its coalesced events), with
 *              their ink; Ctrl or not last
 *   - release: the left button released
 *   - doubleClick: the left button clicked twice (the browser's double click)
 *   - leave:   the pointer left the board, no button held
 *   - key:     a key pressed on the board; whether it was taken (the browser's own action then
 *              prevented)
 *   - cursor:  the cursor to show when the view is not being dragged
 *   - copy, cut: the browser's copy or cut on the board: the clipboard's text, or undefined when
 *              there is nothing to copy (docs/specs/copy-paste.md)
 *   - paste:   the browser's paste on the board, with the clipboard's text; whether it was taken
 *   - files:   files pasted (no point: the view's centre) or dropped at a point on the board
 *              (docs/specs/images.md); whether they were taken. A picture pasted wins over text.
 *   - dragging: the files dragged over the board, as many as there are (0 once they leave or drop)
 *   - icon:    an icon of the library dropped at a point on the board (docs/specs/icon-library.md)
 */
/**
 * Ink
 *
 * Usage:  a point the pointer passed through, in canvas pixels, with the pen's pressure (undefined
 *         for a mouse, which has none) and the time it was seen, in ms (docs/specs/pencil.md).
 */
export interface Ink {
  x: number;
  y: number;
  pressure: number | undefined;
  time: number;
}

export interface ControlHandlers {
  pan: (dx: number, dy: number) => void;
  zoom: (point: Point, factor: number) => void;
  leftPans: () => boolean;
  press: (point: Point, shift: boolean, ink?: Ink, ctrl?: boolean) => void;
  move: (
    point: Point,
    shift: boolean,
    alt: boolean,
    trail?: readonly Ink[],
    ctrl?: boolean,
  ) => void;
  release: (point: Point, shift: boolean, alt: boolean, ctrl?: boolean) => void;
  doubleClick: (point: Point) => void;
  leave: () => void;
  key: (input: KeyInput) => boolean;
  cursor: () => string;
  copy: () => string | undefined;
  cut: () => string | undefined;
  paste: (text: string) => boolean;
  files: (files: File[], point?: Point) => boolean;
  dragging: (count: number) => void;
  icon: (name: string, point: Point) => void;
  /** A page of the lists dropped on the board (docs/specs/ribbon-unified.md, item 12). */
  page: (id: number, point: Point) => void;
}

/**
 * attachControls
 *
 * Args:    canvas: the board's canvas; handlers: what to call
 * Returns: the function that removes the controls. The canvas takes the keyboard at once, and
 * again whenever it is pressed.
 */
export function attachControls(canvas: HTMLCanvasElement, handlers: ControlHandlers): () => void {
  // The view being dragged (Space and the left button, or the middle one), or the left button
  // held for the selection
  let dragging: { id: number; x: number; y: number } | undefined;
  let selecting: number | undefined;
  let space = false;
  // The pointer's last place over the board, for a gesture moved again by Alt
  let last: Point | undefined;

  const pointOf = (event: MouseEvent): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  };
  // A pen's pressure; a mouse's (0.5 while pressed, 0 otherwise) says nothing
  const inkOf = (event: PointerEvent): Ink => ({
    ...pointOf(event),
    pressure: event.pointerType === 'pen' ? event.pressure : undefined,
    time: event.timeStamp,
  });

  const showCursor = (): void => {
    canvas.style.cursor = dragging
      ? 'grabbing'
      : space || handlers.leftPans()
        ? 'grab'
        : handlers.cursor();
  };

  const capture = (id: number): void => {
    try {
      // The drag goes on when the pointer leaves the canvas
      canvas.setPointerCapture(id);
    } catch {
      // A pointer the browser does not know (a synthetic one, the benchmark's) cannot be
      // captured: the drag still works while it stays over the canvas
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (dragging || selecting !== undefined) {
      return;
    }

    canvas.focus({ preventScroll: true });

    if (event.button === MIDDLE || (event.button === LEFT && (space || handlers.leftPans()))) {
      // The middle button would start the browser's autoscroll
      event.preventDefault();
      dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
      capture(event.pointerId);
    } else if (event.button === LEFT) {
      selecting = event.pointerId;
      last = pointOf(event);
      capture(event.pointerId);
      handlers.press(pointOf(event), event.shiftKey, inkOf(event), event.ctrlKey || event.metaKey);
    }

    showCursor();
  };

  const onPointerMove = (event: PointerEvent): void => {
    if (dragging) {
      if (dragging.id === event.pointerId) {
        handlers.pan(event.clientX - dragging.x, event.clientY - dragging.y);
        dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
      }

      return;
    }

    if (selecting === undefined || selecting === event.pointerId) {
      last = pointOf(event);
      // The points seen since the last move (the event itself among them), read only while the
      // button is held
      const seen =
        selecting === undefined
          ? []
          : 'getCoalescedEvents' in event
            ? event.getCoalescedEvents()
            : [];
      const trail =
        selecting === undefined ? undefined : (seen.length > 0 ? seen : [event]).map(inkOf);
      handlers.move(last, event.shiftKey, event.altKey, trail, event.ctrlKey || event.metaKey);
      showCursor();
    }
  };

  const onPointerUp = (event: PointerEvent): void => {
    if (dragging?.id === event.pointerId) {
      dragging = undefined;
    } else if (selecting === event.pointerId) {
      selecting = undefined;
      handlers.release(
        pointOf(event),
        event.shiftKey,
        event.altKey,
        event.ctrlKey || event.metaKey,
      );
    }

    showCursor();
  };

  const onDoubleClick = (event: MouseEvent): void => {
    if (event.button === LEFT && !space && !handlers.leftPans()) {
      handlers.doubleClick(pointOf(event));
      showCursor();
    }
  };

  const onPointerLeave = (): void => {
    if (!dragging && selecting === undefined) {
      // Alt or Ctrl pressed off the board read no hover
      last = undefined;
      handlers.leave();
    }
  };

  const onWheel = (event: WheelEvent): void => {
    // The page never scrolls nor zooms itself over the board
    event.preventDefault();

    if (event.ctrlKey) {
      handlers.zoom(pointOf(event), wheelFactor(event));
      return;
    }

    const { dx, dy } = wheelScroll(event);
    handlers.pan(-dx, -dy);
  };

  // Alt or Ctrl pressed or released over the board: the gesture moved again, snapping or not, or
  // the hover read again (the distances Alt shows); the browser's own use of Alt (its menu)
  // prevented. Ctrl goes on to the keys it begins.
  const onAlt = (event: KeyboardEvent): boolean => {
    const alt = event.key === 'Alt';

    if ((!alt && event.key !== 'Control') || !last) {
      return false;
    }

    const down = event.type === 'keydown';
    handlers.move(
      last,
      event.shiftKey,
      alt ? down : event.altKey,
      undefined,
      alt ? event.ctrlKey || event.metaKey : down,
    );
    showCursor();

    if (alt) {
      event.preventDefault();
    }

    return alt;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (onAlt(event)) {
      return;
    }

    if (event.key === ' ') {
      // Space would scroll the page
      event.preventDefault();
      space = true;
      showCursor();
      return;
    }

    const input = {
      key: event.key,
      code: event.code,
      shift: event.shiftKey,
      ctrl: event.ctrlKey || event.metaKey,
      alt: event.altKey,
    };

    if (handlers.key(input)) {
      event.preventDefault();
      showCursor();
    }
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (onAlt(event)) {
      return;
    }

    if (event.key === ' ') {
      space = false;
      showCursor();
    }
  };

  // The clipboard's events, sent to the canvas while it has the keyboard (a text open has its own)
  const onCopy = (event: ClipboardEvent): void => {
    const text = (event.type === 'cut' ? handlers.cut : handlers.copy)();

    if (text !== undefined && event.clipboardData) {
      event.clipboardData.setData('text/plain', text);
      event.preventDefault();
    }
  };

  const onPaste = (event: ClipboardEvent): void => {
    const files = [...(event.clipboardData?.files ?? [])];

    if (
      files.length > 0
        ? handlers.files(files)
        : handlers.paste(event.clipboardData?.getData('text/plain') ?? '')
    ) {
      event.preventDefault();
    }
  };

  // Files dragged over the board and dropped on it (docs/specs/images.md); text dragged is the
  // browser's
  const fileItems = (event: DragEvent): DataTransferItem[] =>
    [...(event.dataTransfer?.items ?? [])].filter((item) => item.kind === 'file');

  // An icon dragged from the library (docs/specs/icon-library.md), its name the drag's data
  const draggingIcon = (event: DragEvent): boolean =>
    event.dataTransfer?.types.includes(ICON_DRAG_TYPE) ?? false;
  // A page dragged from the lists (docs/specs/ribbon-unified.md, item 12)
  const draggingPage = (event: DragEvent): boolean =>
    event.dataTransfer?.types.includes(PAGE_DRAG_TYPE) ?? false;

  const onDragOver = (event: DragEvent): void => {
    if (draggingIcon(event) || draggingPage(event)) {
      event.preventDefault();

      if (event.dataTransfer) {
        event.dataTransfer.dropEffect = 'copy';
      }

      return;
    }

    const dragged = fileItems(event);

    if (dragged.length === 0) {
      return;
    }

    event.preventDefault();

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy';
    }

    // The pictures among them (a type the system leaves out may be one), counted on the outline
    handlers.dragging(
      dragged.filter((item) => item.type === '' || item.type.startsWith('image/')).length,
    );
  };

  const onDragLeave = (event: DragEvent): void => {
    // Leaving for a child of the canvas's parent is not leaving the board
    if (event.relatedTarget === null || !canvas.contains(event.relatedTarget as Node)) {
      handlers.dragging(0);
    }
  };

  const onDrop = (event: DragEvent): void => {
    if (draggingIcon(event)) {
      event.preventDefault();
      handlers.icon(event.dataTransfer?.getData(ICON_DRAG_TYPE) ?? '', pointOf(event));
      return;
    }

    if (draggingPage(event)) {
      event.preventDefault();
      const id = Number(event.dataTransfer?.getData(PAGE_DRAG_TYPE));

      if (Number.isInteger(id) && id > 0) {
        handlers.page(id, pointOf(event));
      }

      return;
    }

    const files = [...(event.dataTransfer?.files ?? [])];
    handlers.dragging(0);

    if (files.length > 0) {
      event.preventDefault();
      handlers.files(files, pointOf(event));
      canvas.focus({ preventScroll: true });
    }
  };

  const onBlur = (): void => {
    space = false;
    showCursor();
  };

  // The canvas takes the keyboard; it draws no outline of its own
  canvas.tabIndex = 0;
  canvas.style.outline = 'none';
  canvas.focus({ preventScroll: true });
  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('dblclick', onDoubleClick);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKeyDown);
  canvas.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('blur', onBlur);
  canvas.addEventListener('copy', onCopy);
  canvas.addEventListener('cut', onCopy);
  canvas.addEventListener('paste', onPaste);
  canvas.addEventListener('dragover', onDragOver);
  canvas.addEventListener('dragleave', onDragLeave);
  canvas.addEventListener('drop', onDrop);

  return () => {
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('dblclick', onDoubleClick);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('keydown', onKeyDown);
    canvas.removeEventListener('keyup', onKeyUp);
    canvas.removeEventListener('blur', onBlur);
    canvas.removeEventListener('copy', onCopy);
    canvas.removeEventListener('cut', onCopy);
    canvas.removeEventListener('paste', onPaste);
    canvas.removeEventListener('dragover', onDragOver);
    canvas.removeEventListener('dragleave', onDragLeave);
    canvas.removeEventListener('drop', onDrop);
  };
}

// A wheel's deltas in pixels, whatever unit the browser reports them in
function pixelsPer(event: Pick<WheelEvent, 'deltaMode'>): number {
  return event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? PIXELS_PER_LINE
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? PIXELS_PER_PAGE
      : 1;
}

/**
 * wheelFactor
 *
 * Args:    event: a wheel event with Ctrl, or a pinch (its deltaY, deltaMode and ctrlKey)
 * Returns: the zoom factor it asks for: above 1 when the wheel goes up (toward the screen), the
 * same for the same distance whatever unit the browser reports it in; a pinch's small deltas
 * zoom faster per pixel than a mouse's notches
 */
export function wheelFactor(event: Pick<WheelEvent, 'deltaY' | 'deltaMode' | 'ctrlKey'>): number {
  const unit = pixelsPer(event);
  const pinch =
    event.ctrlKey &&
    event.deltaMode === WheelEvent.DOM_DELTA_PIXEL &&
    Math.abs(event.deltaY) < NOTCH_PX;
  const perPixel = pinch ? PINCH_ZOOM_PER_PIXEL : WHEEL_ZOOM_PER_PIXEL;

  return Math.exp(-event.deltaY * unit * perPixel);
}

/**
 * wheelScroll
 *
 * Args:    event: a wheel event without Ctrl (its deltas, deltaMode and shiftKey)
 * Returns: how far it scrolls, in screen pixels: down and right positive; with Shift, a vertical
 * wheel scrolls sideways
 */
export function wheelScroll(
  event: Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'shiftKey'>,
): { dx: number; dy: number } {
  const unit = pixelsPer(event);

  if (event.shiftKey && event.deltaX === 0) {
    return { dx: event.deltaY * unit, dy: 0 };
  }

  return { dx: event.deltaX * unit, dy: event.deltaY * unit };
}
