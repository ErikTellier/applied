// The colour picker's pipette (docs/specs/variables-and-prefabs.md, item 8): any colour seen in the
// window taken. Where the browser has the EyeDropper API (Chrome, Edge and the desktop app's
// WebView2), the system's own pipette is opened, which reads the whole screen. Elsewhere the next
// click is read: on the board, the pixel the board's canvas draws there (the engine gives its
// reader to `setPipetteBoard`); off it, the colour of the element under the pointer. Escape gives up.
//
// On a linked object it takes the variable, not its value: every colour taken goes through
// `takePicked`, with the colours of the object it was read on when the point is known (the
// fallback's click; the EyeDropper gives none, and the variable is then known by its value alone).
import { parseHex } from '@applied/contracts/brick';
import type { Variable } from '../api/variables.js';
import type { SeenPaints } from '../board/colour-usage.js';
import { boardPaints } from '../board/palette-glsl.js';
import { boardVariables, variablePicked } from '../board/variables.js';

/**
 * PipettePick
 *
 * Usage:  a colour the pipette took: its value, 0xRRGGBBFF, and the colours of the board's object it
 *         was read on, when known.
 */
export interface PipettePick {
  rgba: number;
  object?: SeenPaints | undefined;
}

/**
 * PipetteBoard
 *
 * Usage:  what the engine running reads at a point of the window (its CSS pixels): the colour drawn
 *         there, and the colours of the object seen there, undefined where there is none.
 */
export interface PipetteBoard {
  pixelAt: (clientX: number, clientY: number) => number | undefined;
  paintsAt: (clientX: number, clientY: number) => SeenPaints | undefined;
}

let board: PipetteBoard | undefined;

/**
 * setPipetteBoard
 *
 * Args:    reader: what reads the board at a point of the window, undefined when the board stops
 * Purpose: the pipette's fallback reads the board's canvas and its objects through it
 */
export function setPipetteBoard(reader: PipetteBoard | undefined): void {
  board = reader;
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
 * Args:    pick: a colour the pipette took; page: the page shown; apply: what puts a colour on what
 *          is edited; follow: what links it to a variable, left out where none can be (a variable's
 *          own value, a page's background)
 * Purpose: the one place a picked colour goes through: the variable it is, followed, else its value,
 *          applied as any colour of the picker is
 */
export function takePicked(
  pick: PipettePick,
  page: number | undefined,
  apply: (rgba: number) => void,
  follow?: (variable: Variable) => void,
): void {
  const variable =
    follow && variablePicked(pick, boardVariables.all(), { page, paints: boardPaints });

  if (variable) {
    follow(variable);
  } else {
    apply(pick.rgba);
  }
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
      window.removeEventListener('pointerdown', onPress, true);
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
    // Caught at the window, before the panels that close on a press outside them: the picker stays
    // open, as it does with the browser's own pipette, and its swatches may be read too
    const onPress = (event: PointerEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      const { clientX: x, clientY: y } = event;
      // The layer out of the way, to read what lies under it
      layer.style.pointerEvents = 'none';
      const drawn = board?.pixelAt(x, y);

      if (drawn !== undefined) {
        done({ rgba: drawn, object: board?.paintsAt(x, y) });
        return;
      }

      const rgba = elementColour(x, y);
      done(rgba === undefined ? undefined : { rgba });
    };
    window.addEventListener('pointerdown', onPress, true);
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
