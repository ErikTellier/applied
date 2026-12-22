// @vitest-environment jsdom
// The pipette (src/ui/pipette.ts, src/ui/seen-colour.ts): the colour seen at a point, whatever lies
// there from the top down; the preview by the pointer, read once a frame at most and never while the
// pointer rests; the click that takes what it shows, the object's own variable among two of one
// value; and Escape, which gives it up alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { boardPaints } from '../../src/board/palette-glsl.js';
import { boardVariables } from '../../src/board/variables.js';
import { setPipetteBoard } from '../../src/ui/pipette-board.js';
import { isPicking, pickColour } from '../../src/ui/pipette.js';
import { cssColour, gradientColours, seenColour } from '../../src/ui/seen-colour.js';

const VIOLET = 0x7c3aedff;

// An element of a background, in another or in the page
function element(background: string, more: Record<string, string> = {}, parent?: Element) {
  const made = document.createElement('div');
  Object.assign(made.style, { background, ...more });
  (parent ?? document.body).append(made);
  return made;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('cssColour', () => {
  it('reads the colours a browser computes, and nothing else', () => {
    expect(cssColour('rgb(124, 58, 237)')).toBe(VIOLET);
    expect(cssColour('rgba(255, 0, 0, 0.5)')).toBe(0xff000080);
    expect(cssColour('color(srgb 1 0.5 0 / 0.5)')).toBe(0xff800080);
    expect(cssColour('none')).toBeUndefined();
  });
});

describe('seenColour', () => {
  it('gives the first background that shows, not the letters of a clear element', () => {
    const panel = element('rgb(241, 243, 245)');
    const row = element('transparent', { color: 'rgb(0, 0, 0)' }, panel);
    expect(seenColour([row, panel], 0, 0)).toBe(0xf1f3f5ff);
    // Nothing but the window
    expect(seenColour([row], 0, 0)).toBe(0xffffffff);
  });

  it('lays what is seen through over what is under it, the opacity of what holds it counted', () => {
    const under = element('rgb(0, 0, 0)');
    const holder = element('transparent', { opacity: '0.5' });
    const over = element('rgb(200, 100, 0)', {}, holder);
    expect(seenColour([over, holder, under], 0, 0)).toBe(0x643200ff);
  });

  it('gives the board’s pixel where the board shows, under what is clear over it', () => {
    const host = element('rgb(1, 2, 3)');
    const canvas = element('transparent', {}, host);
    const clear = element('transparent');
    const rgba = vi.fn(() => VIOLET);
    expect(seenColour([clear, canvas, host], 0, 0, { host, rgba })).toBe(VIOLET);
    expect(rgba).toHaveBeenCalledTimes(1);
    // A panel over it: the board is not read
    expect(seenColour([element('rgb(9, 9, 9)'), canvas], 0, 0, { host, rgba })).toBe(0x090909ff);
    expect(rgba).toHaveBeenCalledTimes(1);
  });
});

describe('gradientColours', () => {
  const box = { left: 100, top: 100, width: 200, height: 100 };

  it('works out the linear gradients at a point, the top one first', () => {
    const square =
      'linear-gradient(to top, rgb(0, 0, 0), rgba(0, 0, 0, 0)), linear-gradient(to right, rgb(255, 255, 255), rgba(0, 0, 0, 0))';
    expect(gradientColours(square, box, 100, 100)).toEqual([0x00000000, 0xffffffff]);
    expect(gradientColours(square, box, 200, 150)).toEqual([0x00000080, 0xffffff80]);
  });

  it('follows the stops’ places and an angle, and leaves out what is no linear gradient', () => {
    const stops =
      'linear-gradient(90deg, rgb(255, 0, 0) 0%, rgb(0, 0, 255) 50%, rgb(0, 0, 0) 100%)';
    expect(gradientColours(stops, box, 150, 120)).toEqual([0x800080ff]);
    expect(gradientColours(stops, box, 250, 120)).toEqual([0x000080ff]);
    expect(gradientColours('none', box, 150, 120)).toEqual([]);
    expect(gradientColours('radial-gradient(rgb(1, 2, 3), rgb(4, 5, 6))', box, 150, 120)).toEqual(
      [],
    );
  });
});

describe('pickColour', () => {
  const frames: FrameRequestCallback[] = [];
  const pixelAt = vi.fn(() => VIOLET);
  let host: HTMLElement;

  const runFrames = (): void => {
    for (const frame of frames.splice(0)) {
      frame(0);
    }
  };
  const layer = (): Element | null => document.querySelector('.pipette-layer');
  const preview = (): HTMLElement | null => document.querySelector('.pipette-preview');
  const move = (x: number, y: number): void => {
    layer()?.dispatchEvent(new MouseEvent('pointermove', { clientX: x, clientY: y }));
  };
  const click = (x: number, y: number): void => {
    layer()?.dispatchEvent(new MouseEvent('click', { clientX: x, clientY: y, bubbles: true }));
  };

  beforeEach(() => {
    frames.length = 0;
    pixelAt.mockClear();
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames.length = 0;
    });
    host = element('transparent');
    document.elementsFromPoint = () => [layer(), host].filter((one) => one !== null);
    boardVariables.set([
      { id: 1, name: 'Brand', kind: 'colour', ord: 1, colour: 20, rgba: VIOLET },
      { id: 2, name: 'Accent', kind: 'colour', ord: 2, colour: 21, rgba: VIOLET },
    ]);
    boardPaints.setOwn([
      [20, VIOLET],
      [21, VIOLET],
    ]);
    const accent = { paint: 21, row: 'own' as const };
    setPipetteBoard({
      host,
      pixelAt,
      // Accent's object on the left, none on the right
      paintsAt: (x) => (x < 100 ? { paints: [accent], body: accent } : undefined),
    });
  });

  afterEach(() => {
    setPipetteBoard(undefined);
    boardVariables.set([]);
    vi.unstubAllGlobals();
  });

  it('shows what a click would take, read once a frame and only after a move, then takes it', async () => {
    const picked = pickColour({ page: 1 });
    expect(preview()?.hidden).toBe(true);
    runFrames();
    expect(pixelAt).not.toHaveBeenCalled();

    move(10, 10);
    move(11, 10);
    move(12, 10);
    runFrames();
    expect(pixelAt).toHaveBeenCalledTimes(1);
    expect(preview()?.hidden).toBe(false);
    expect(preview()?.textContent).toBe('Accent');

    runFrames();
    expect(pixelAt).toHaveBeenCalledTimes(1);

    // Brand first, of the same value, where no object says which
    move(200, 10);
    runFrames();
    expect(preview()?.textContent).toBe('Brand');

    move(12, 10);
    runFrames();
    expect(pixelAt).toHaveBeenCalledTimes(3);
    click(12, 10);
    expect((await picked)?.variable?.name).toBe('Accent');
    expect(pixelAt).toHaveBeenCalledTimes(3);
    expect(layer()).toBeNull();
    expect(isPicking()).toBe(false);
  });

  it('gives the colour alone where no variable can be followed', async () => {
    const picked = pickColour();
    move(10, 10);
    runFrames();
    expect(preview()?.querySelector<HTMLElement>('.pipette-name')?.hidden).toBe(true);
    click(10, 10);
    expect(await picked).toEqual({ rgba: VIOLET });
  });

  it('takes the variable a swatch of the interface stands for', async () => {
    const swatch = element('rgb(124, 58, 237)');
    swatch.dataset['paint'] = '21';
    document.elementsFromPoint = () => [swatch];
    const picked = pickColour({ page: 1 });
    click(5, 5);
    expect((await picked)?.variable?.name).toBe('Accent');
    expect(pixelAt).not.toHaveBeenCalled();
  });

  it('is given up by Escape, which nothing else hears, and by a second one', async () => {
    const heard = vi.fn();
    document.body.addEventListener('keydown', heard);
    const first = pickColour();
    const second = pickColour();
    expect(await first).toBeUndefined();
    expect(isPicking()).toBe(true);
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(await second).toBeUndefined();
    expect(heard).not.toHaveBeenCalled();
    expect(layer()).toBeNull();
  });
});
