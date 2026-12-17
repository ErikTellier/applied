// @vitest-environment jsdom
// The controls (docs/specs/selection.md, criterion 6): the wheel scrolls (sideways with Shift),
// Ctrl and the wheel or a pinch zoom toward the pointer, Space and a left drag or a middle drag
// drag the view, a left drag goes to the selection, the keys too; with the Hand tool, a left drag
// drags the view (interface-shell.md); the wheel's zoom is the same for the same distance whatever
// its unit. The browser's copy, cut and paste on the board go to the engine
// (docs/specs/copy-paste.md). Alt pressed or released during a drag moves it again
// (docs/specs/snap-guides.md).
import { PAGE_DRAG_TYPE } from '../../src/board/notebook.js';
import {
  attachControls,
  wheelFactor,
  wheelScroll,
  type ControlHandlers,
  type KeyInput,
} from '../../src/board/board-controls.js';

const PIXEL = 0;
const LINE = 1;
const PAGE = 2;

function setup(hand = false) {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const handlers = {
    pan: vi.fn(),
    zoom: vi.fn(),
    leftPans: vi.fn(() => hand),
    press: vi.fn(),
    move: vi.fn(),
    release: vi.fn(),
    doubleClick: vi.fn(),
    leave: vi.fn(),
    key: vi.fn((input: KeyInput) => input.key === 'Escape'),
    cursor: vi.fn(() => 'default'),
    copy: vi.fn((): string | undefined => 'copié'),
    cut: vi.fn((): string | undefined => undefined),
    paste: vi.fn((text: string) => text !== ''),
    files: vi.fn(() => true),
    dragging: vi.fn(),
    icon: vi.fn(),
    page: vi.fn(),
  } satisfies ControlHandlers;
  const detach = attachControls(canvas, handlers);
  const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): void => {
    canvas.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, ...init }),
    );
  };
  const key = (type: string, value: string, init: KeyboardEventInit = {}): KeyboardEvent => {
    const event = new KeyboardEvent(type, {
      key: value,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    canvas.dispatchEvent(event);
    return event;
  };

  return { canvas, handlers, detach, pointer, key };
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('attachControls', () => {
  it('scrolls with the wheel, sideways with Shift, zooms with Ctrl toward the pointer', () => {
    const { canvas, handlers } = setup();

    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));
    expect(handlers.pan).toHaveBeenLastCalledWith(-0, -100);

    canvas.dispatchEvent(
      new WheelEvent('wheel', { deltaY: 100, shiftKey: true, cancelable: true }),
    );
    expect(handlers.pan).toHaveBeenLastCalledWith(-100, -0);

    canvas.dispatchEvent(
      new WheelEvent('wheel', {
        deltaY: -100,
        ctrlKey: true,
        clientX: 30,
        clientY: 40,
        cancelable: true,
      }),
    );
    expect(handlers.zoom).toHaveBeenCalledTimes(1);
    expect(handlers.zoom.mock.calls[0]?.[0]).toEqual({ x: 30, y: 40 });
    expect(handlers.zoom.mock.calls[0]?.[1]).toBeGreaterThan(1);
    expect(handlers.pan).toHaveBeenCalledTimes(2);
  });

  it('gives a left drag to the selection, from press to release', () => {
    const { handlers, pointer } = setup();

    pointer('pointerdown', 10, 20, { button: 0, shiftKey: true });
    pointer('pointermove', 30, 40, { buttons: 1 });
    pointer('pointerup', 30, 40, { button: 0 });

    expect(handlers.press).toHaveBeenCalledWith(
      { x: 10, y: 20 },
      true,
      expect.objectContaining({ x: 10, y: 20, pressure: undefined }),
      false,
    );
    // The points seen since the last move, with their ink, while the button is held
    expect(handlers.move).toHaveBeenCalledWith(
      { x: 30, y: 40 },
      false,
      false,
      [expect.objectContaining({ x: 30, y: 40 })],
      false,
    );
    expect(handlers.release).toHaveBeenCalledWith({ x: 30, y: 40 }, false, false, false);
    expect(handlers.pan).not.toHaveBeenCalled();
  });

  it('moves the pointer again at its last place when Alt or Ctrl is pressed or released', () => {
    const { handlers, pointer, key } = setup();

    // The pointer never seen over the board: Alt is the browser's
    expect(key('keydown', 'Alt', { altKey: true }).defaultPrevented).toBe(false);
    expect(handlers.move).not.toHaveBeenCalled();

    pointer('pointerdown', 10, 20, { button: 0 });
    pointer('pointermove', 30, 40, { buttons: 1, altKey: true });
    expect(handlers.move).toHaveBeenLastCalledWith(
      { x: 30, y: 40 },
      false,
      true,
      [expect.objectContaining({ x: 30, y: 40 })],
      false,
    );

    expect(key('keyup', 'Alt').defaultPrevented).toBe(true);
    expect(handlers.move).toHaveBeenLastCalledWith(
      { x: 30, y: 40 },
      false,
      false,
      undefined,
      false,
    );
    expect(key('keydown', 'Alt', { altKey: true }).defaultPrevented).toBe(true);
    expect(handlers.move).toHaveBeenLastCalledWith({ x: 30, y: 40 }, false, true, undefined, false);
    // Ctrl suspends the snap (docs/specs/variables-and-prefabs.md, item 5): the move read again
    // with it, the key going on to the keys
    key('keydown', 'Control', { ctrlKey: true, altKey: true });
    expect(handlers.move).toHaveBeenLastCalledWith({ x: 30, y: 40 }, false, true, undefined, true);
    expect(handlers.key).toHaveBeenCalledTimes(2);
    pointer('pointerup', 30, 40, { button: 0 });
  });

  it('passes a double click of the left button on, where it was', () => {
    const { canvas, handlers } = setup();

    canvas.dispatchEvent(
      new MouseEvent('dblclick', { button: 0, clientX: 12, clientY: 34, bubbles: true }),
    );

    expect(handlers.doubleClick).toHaveBeenCalledWith({ x: 12, y: 34 });
  });

  it('drags the view with the middle button, and with Space and the left one', () => {
    const { canvas, handlers, pointer, key } = setup();

    pointer('pointerdown', 10, 10, { button: 1 });
    pointer('pointermove', 25, 5);
    pointer('pointerup', 25, 5, { button: 1 });
    expect(handlers.pan).toHaveBeenLastCalledWith(15, -5);

    expect(key('keydown', ' ').defaultPrevented).toBe(true);
    expect(canvas.style.cursor).toBe('grab');
    pointer('pointerdown', 10, 10, { button: 0 });
    expect(canvas.style.cursor).toBe('grabbing');
    pointer('pointermove', 12, 30);
    pointer('pointerup', 12, 30, { button: 0 });
    key('keyup', ' ');

    expect(handlers.pan).toHaveBeenLastCalledWith(2, 20);
    expect(handlers.press).not.toHaveBeenCalled();
    expect(canvas.style.cursor).toBe('default');
  });

  it('drags the view with the left button with the Hand tool, its cursor grab', () => {
    const { canvas, handlers, pointer } = setup(true);

    pointer('pointermove', 10, 10);
    expect(canvas.style.cursor).toBe('grab');
    pointer('pointerdown', 10, 10, { button: 0 });
    expect(canvas.style.cursor).toBe('grabbing');
    pointer('pointermove', 30, 15);
    pointer('pointerup', 30, 15, { button: 0 });
    canvas.dispatchEvent(new MouseEvent('dblclick', { button: 0, bubbles: true }));

    expect(handlers.pan).toHaveBeenLastCalledWith(20, 5);
    expect(handlers.press).not.toHaveBeenCalled();
    expect(handlers.doubleClick).not.toHaveBeenCalled();
    expect(canvas.style.cursor).toBe('grab');
  });

  it('passes a key with its place on the keyboard and Ctrl or ⌘', () => {
    const { handlers, key } = setup();

    key('keydown', ')', { code: 'Digit0', shiftKey: true });
    key('keydown', '+', { code: 'Equal', metaKey: true });

    expect(handlers.key).toHaveBeenNthCalledWith(1, {
      key: ')',
      code: 'Digit0',
      shift: true,
      ctrl: false,
      alt: false,
    });
    expect(handlers.key).toHaveBeenNthCalledWith(2, {
      key: '+',
      code: 'Equal',
      shift: false,
      ctrl: true,
      alt: false,
    });
  });

  it('passes the keys to the selection, the page keeping those it does not take', () => {
    const { canvas, handlers, key } = setup();

    expect(document.activeElement).toBe(canvas);
    expect(key('keydown', 'Escape').defaultPrevented).toBe(true);
    expect(key('keydown', 'a').defaultPrevented).toBe(false);
    expect(handlers.key).toHaveBeenCalledTimes(2);
  });

  it('takes a page dragged from the lists, and drops its id where it lands', () => {
    const { canvas, handlers } = setup();
    // jsdom has no DataTransfer: the drag's data as the board reads it
    const drag = (type: string): Event => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, {
        clientX: 40,
        clientY: 30,
        dataTransfer: {
          types: [PAGE_DRAG_TYPE, 'text/plain'],
          files: [],
          items: [],
          dropEffect: 'none',
          getData: (kind: string) => (kind === PAGE_DRAG_TYPE ? '7' : 'Geometry'),
        },
      });
      canvas.dispatchEvent(event);
      return event;
    };

    expect(drag('dragover').defaultPrevented).toBe(true);
    expect(drag('drop').defaultPrevented).toBe(true);
    expect(handlers.page).toHaveBeenCalledWith(7, expect.objectContaining({}));
    expect(handlers.files).not.toHaveBeenCalled();
  });

  it('stops listening once detached', () => {
    const { canvas, handlers, detach } = setup();
    detach();

    canvas.dispatchEvent(new WheelEvent('wheel', { deltaY: 100, cancelable: true }));

    expect(handlers.pan).not.toHaveBeenCalled();
  });
});

describe('wheelFactor', () => {
  it('zooms in when the wheel goes up, out when it goes down, by inverse amounts', () => {
    const up = wheelFactor({ deltaY: -100, deltaMode: PIXEL, ctrlKey: true });
    const down = wheelFactor({ deltaY: 100, deltaMode: PIXEL, ctrlKey: true });

    expect(up).toBeGreaterThan(1);
    expect(down).toBeLessThan(1);
    expect(up * down).toBeCloseTo(1, 12);
  });

  it('gives the same zoom for the same distance in pixels, lines or pages', () => {
    const pixels = wheelFactor({ deltaY: 48, deltaMode: PIXEL, ctrlKey: false });
    const lines = wheelFactor({ deltaY: 3, deltaMode: LINE, ctrlKey: true });
    const page = wheelFactor({ deltaY: 1, deltaMode: PAGE, ctrlKey: true });

    expect(lines).toBeCloseTo(pixels, 12);
    expect(page).toBeCloseTo(wheelFactor({ deltaY: 800, deltaMode: PIXEL, ctrlKey: true }), 12);
  });

  it('zooms faster per pixel for a trackpad pinch than for a mouse’s notch', () => {
    const pinch = wheelFactor({ deltaY: -10, deltaMode: PIXEL, ctrlKey: true });
    const notch = wheelFactor({ deltaY: -100, deltaMode: PIXEL, ctrlKey: true });

    expect(Math.log(pinch) / 10).toBeGreaterThan(Math.log(notch) / 100);
  });

  it('does not zoom without a vertical delta', () => {
    expect(wheelFactor({ deltaY: 0, deltaMode: PIXEL, ctrlKey: true })).toBe(1);
  });
});

describe('wheelScroll', () => {
  it('scrolls by the wheel’s pixels, lines counted 16 px, sideways with Shift', () => {
    expect(wheelScroll({ deltaX: 5, deltaY: 3, deltaMode: LINE, shiftKey: false })).toEqual({
      dx: 80,
      dy: 48,
    });
    expect(wheelScroll({ deltaX: 0, deltaY: 40, deltaMode: PIXEL, shiftKey: true })).toEqual({
      dx: 40,
      dy: 0,
    });
  });

  it('gives the clipboard’s copy, cut and paste to the engine, the default prevented when taken', () => {
    const { canvas, handlers } = setup();
    // A clipboard event with its data, as the browser sends it (jsdom has none)
    const clipboard = (type: string, text = ''): { event: Event; data: Map<string, string> } => {
      const data = new Map([['text/plain', text]]);
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'clipboardData', {
        value: {
          setData: (format: string, value: string) => data.set(format, value),
          getData: (format: string) => data.get(format) ?? '',
        },
      });
      canvas.dispatchEvent(event);
      return { event, data };
    };

    const copied = clipboard('copy');
    expect(handlers.copy).toHaveBeenCalledTimes(1);
    expect(copied.data.get('text/plain')).toBe('copié');
    expect(copied.event.defaultPrevented).toBe(true);

    // Nothing to cut: the browser's own
    const cut = clipboard('cut');
    expect(handlers.cut).toHaveBeenCalledTimes(1);
    expect(cut.event.defaultPrevented).toBe(false);

    const pasted = clipboard('paste', 'Bonjour');
    expect(handlers.paste).toHaveBeenCalledWith('Bonjour');
    expect(pasted.event.defaultPrevented).toBe(true);
    expect(clipboard('paste').event.defaultPrevented).toBe(false);
  });
});
