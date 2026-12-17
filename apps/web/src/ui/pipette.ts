// The colour picker's pipette (docs/specs/variables-and-prefabs.md, item 8): any colour seen in the
// window taken. Where the browser has the EyeDropper API (Chrome, Edge and the desktop app's
// WebView2), the system's own pipette is opened, which reads the whole screen. Elsewhere the next
// click is read: on the board, the pixel the board's canvas draws there (the engine gives its
// reader to `setBoardPixels`); off it, the colour of the element under the pointer. Escape gives up.
//
// HOOK FOR THE VARIABLES (step 2, "on a linked object it takes the variable"): every colour the
// pipette takes goes through `takePicked`, with the point it was read at when one is known (the
// fallback's click; the EyeDropper gives none). Resolving it to a variable belongs there: the
// variable linked on the object under `pick.at`, or else the variable whose value is `pick.rgba`.
import { parseHex } from '@applied/contracts/brick';

/**
 * PipettePick
 *
 * Usage:  a colour the pipette took: its value, 0xRRGGBBFF, and the point of the window it was read
 *         at (CSS pixels of the window), when known.
 */
export interface PipettePick {
  rgba: number;
  at?: { x: number; y: number } | undefined;
}

// The board's pixel reader, given by the engine running: a point of the window in, a colour out
type PixelReader = (clientX: number, clientY: number) => number | undefined;

let boardPixels: PixelReader | undefined;

/**
 * setBoardPixels
 *
 * Args:    reader: what reads the board's colour at a point of the window, undefined when the board
 *          stops
 * Purpose: the pipette's fallback reads the board's canvas through it
 */
export function setBoardPixels(reader: PixelReader | undefined): void {
  boardPixels = reader;
}

// The EyeDropper API, as Chromium has it
interface EyeDropperLike {
  open: (options?: { signal?: AbortSignal }) => Promise<{ sRGBHex: string }>;
}

/**
 * hasEyeDropper
 *
 * Returns: whether the browser opens its own pipette
 */
export const hasEyeDropper = (): boolean => 'EyeDropper' in window;

/**
 * pickColour
 *
 * Returns: the colour taken, undefined when the person gave up (Escape)
 */
export async function pickColour(): Promise<PipettePick | undefined> {
  if (hasEyeDropper()) {
    const Dropper = (window as unknown as { EyeDropper: new () => EyeDropperLike }).EyeDropper;

    try {
      const { sRGBHex } = await new Dropper().open();
      const rgba = parseHex(sRGBHex);
      return rgba === undefined ? undefined : { rgba: (rgba | 0xff) >>> 0 };
    } catch {
      return undefined;
    }
  }

  return clickedColour();
}

/**
 * takePicked
 *
 * Args:    pick: a colour the pipette took; apply: what puts a colour on the selection
 * Purpose: the one place a picked colour goes through (see the hook above): today its value,
 *          applied as any colour of the picker is
 */
export function takePicked(pick: PipettePick, apply: (rgba: number) => void): void {
  apply(pick.rgba);
}

// The next click of the window read: a layer over everything, a crosshair, Escape to give up
function clickedColour(): Promise<PipettePick | undefined> {
  return new Promise((resolve) => {
    const layer = document.createElement('div');
    layer.dataset['testid'] = 'pipette-layer';
    Object.assign(layer.style, {
      position: 'fixed',
      inset: '0',
      zIndex: '2147483647',
      cursor: 'crosshair',
    });
    const done = (pick: PipettePick | undefined): void => {
      layer.remove();
      window.removeEventListener('keydown', onKey, true);
      resolve(pick);
    };
    const onKey = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        done(undefined);
      }
    };
    layer.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      event.stopPropagation();
      const at = { x: event.clientX, y: event.clientY };
      // The layer out of the way, to read what lies under it
      layer.style.pointerEvents = 'none';
      const rgba = boardPixels?.(at.x, at.y) ?? elementColour(at.x, at.y);
      done(rgba === undefined ? undefined : { rgba, at });
    });
    window.addEventListener('keydown', onKey, true);
    document.body.append(layer);
  });
}

// The colour of the element under a point: its background, else its text's
function elementColour(x: number, y: number): number | undefined {
  const element = document.elementFromPoint(x, y);

  if (!element) {
    return undefined;
  }

  const style = getComputedStyle(element);
  const background = cssColour(style.backgroundColor);
  return background !== undefined && (background & 0xff) !== 0
    ? (background | 0xff) >>> 0
    : cssColour(style.color);
}

// An `rgb()` or `rgba()` CSS value as 0xRRGGBBAA
function cssColour(value: string): number | undefined {
  const parts = /rgba?\(([^)]+)\)/
    .exec(value)?.[1]
    ?.split(/[\s,/]+/)
    .filter(Boolean);

  if (!parts || parts.length < 3) {
    return undefined;
  }

  const [r = 0, g = 0, b = 0] = parts.slice(0, 3).map(Number);
  const alpha = parts[3] === undefined ? 1 : Number(parts[3]);
  return ((r << 24) | (g << 16) | (b << 8) | Math.round(alpha * 255)) >>> 0;
}
