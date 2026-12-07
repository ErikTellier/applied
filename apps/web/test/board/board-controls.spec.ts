// The wheel's zoom: the same distance zooms the same, whatever unit the browser reports it in,
// up zooms in, and a pinch zooms faster per pixel.
import { wheelFactor } from '../../src/board/board-controls.js';

// WheelEvent's deltaMode constants, without a DOM
const PIXEL = 0;
const LINE = 1;
const PAGE = 2;

beforeAll(() => {
  vi.stubGlobal('WheelEvent', {
    DOM_DELTA_PIXEL: PIXEL,
    DOM_DELTA_LINE: LINE,
    DOM_DELTA_PAGE: PAGE,
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('wheelFactor', () => {
  it('zooms in when the wheel goes up, out when it goes down, by inverse amounts', () => {
    const up = wheelFactor({ deltaY: -100, deltaMode: PIXEL, ctrlKey: false });
    const down = wheelFactor({ deltaY: 100, deltaMode: PIXEL, ctrlKey: false });

    expect(up).toBeGreaterThan(1);
    expect(down).toBeLessThan(1);
    expect(up * down).toBeCloseTo(1, 12);
  });

  it('gives the same zoom for the same distance in pixels, lines or pages', () => {
    const pixels = wheelFactor({ deltaY: 48, deltaMode: PIXEL, ctrlKey: false });
    const lines = wheelFactor({ deltaY: 3, deltaMode: LINE, ctrlKey: false });
    const page = wheelFactor({ deltaY: 1, deltaMode: PAGE, ctrlKey: false });

    expect(lines).toBeCloseTo(pixels, 12);
    expect(page).toBeCloseTo(wheelFactor({ deltaY: 800, deltaMode: PIXEL, ctrlKey: false }), 12);
  });

  it('zooms faster per pixel for a trackpad pinch', () => {
    const pinch = wheelFactor({ deltaY: -10, deltaMode: PIXEL, ctrlKey: true });
    const wheel = wheelFactor({ deltaY: -10, deltaMode: PIXEL, ctrlKey: false });

    expect(pinch).toBeGreaterThan(wheel);
  });

  it('does not zoom without a vertical delta', () => {
    expect(wheelFactor({ deltaY: 0, deltaMode: PIXEL, ctrlKey: false })).toBe(1);
  });
});
