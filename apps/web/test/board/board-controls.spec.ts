// @vitest-environment jsdom
// The controls (docs/specs/selection.md, criterion 6): the wheel scrolls (sideways with Shift),
// Ctrl and the wheel or a pinch zoom toward the pointer, Space and a left drag or a middle drag
// drag the view, a left drag goes to the selection, the keys too; the wheel's zoom is the same
// for the same distance whatever its unit.
import {
  attachControls,
  wheelFactor,
  wheelScroll,
  type ControlHandlers,
} from '../../src/board/board-controls.js';

const PIXEL = 0;
const LINE = 1;
const PAGE = 2;

function setup() {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const handlers = {
    pan: vi.fn(),
    zoom: vi.fn(),
    press: vi.fn(),
    move: vi.fn(),
    release: vi.fn(),
    doubleClick: vi.fn(),
    leave: vi.fn(),
    key: vi.fn((key: string) => key === 'Escape'),
    cursor: vi.fn(() => 'default'),
  } satisfies ControlHandlers;
  const detach = attachControls(canvas, handlers);
  const pointer = (type: string, x: number, y: number, init: PointerEventInit = {}): void => {
    canvas.dispatchEvent(
      new PointerEvent(type, { clientX: x, clientY: y, pointerId: 1, bubbles: true, ...init }),
    );
  };
  const key = (type: string, value: string): KeyboardEvent => {
    const event = new KeyboardEvent(type, { key: value, bubbles: true, cancelable: true });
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

    expect(handlers.press).toHaveBeenCalledWith({ x: 10, y: 20 }, true);
    expect(handlers.move).toHaveBeenCalledWith({ x: 30, y: 40 }, false);
    expect(handlers.release).toHaveBeenCalledWith({ x: 30, y: 40 }, false);
    expect(handlers.pan).not.toHaveBeenCalled();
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

  it('passes the keys to the selection, the page keeping those it does not take', () => {
    const { canvas, handlers, key } = setup();

    expect(document.activeElement).toBe(canvas);
    expect(key('keydown', 'Escape').defaultPrevented).toBe(true);
    expect(key('keydown', 'a').defaultPrevented).toBe(false);
    expect(handlers.key).toHaveBeenCalledTimes(2);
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
});
