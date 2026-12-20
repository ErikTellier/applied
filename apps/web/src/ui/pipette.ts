// The colour picker's pipette (docs/specs/variables-and-prefabs.md, item 8): any colour seen in the
// window taken with a click. It is the board's own in every browser, never the system's EyeDropper:
// that one gives a colour without its point, and the point is what tells which object, and so which
// variable, the person meant. A layer over the window keeps the pointer from what is under it; by
// the pointer, the colour a click would take is shown, with the variable's name when it would take
// one. It is read at most once an animation frame, and only after the pointer moved. Escape gives up.
//
// On a linked object the variable is taken, not its value (variablePicked). Over the board, the
// engine gives the pixel drawn and the colours of the object there (setPipetteBoard); over the
// interface, seen-colour.ts reads what is seen, and a swatch that stands for one of the board's
// colours says which by its `data-paint`.
import type { Variable } from '../api/variables.js';
import type { SeenPaints } from '../board/colour-usage.js';
import { boardPaints, FILL_ROW } from '../board/palette-glsl.js';
import { boardVariables, variablePicked } from '../board/variables.js';
import { seenColour } from './seen-colour.js';
import './pipette.css';

/**
 * PipettePick
 *
 * Usage:  what the pipette took: the colour seen, 0xRRGGBBFF, and the variable to follow instead,
 *         when there is one.
 */
export interface PipettePick {
  rgba: number;
  variable?: Variable | undefined;
}

/**
 * PipetteBoard
 *
 * Usage:  what the engine running reads at a point of the window (its CSS pixels): the element the
 *         board is drawn in, the colour drawn there, and the colours of the object seen there,
 *         undefined where there is none.
 */
export interface PipetteBoard {
  host: HTMLElement;
  pixelAt: (clientX: number, clientY: number) => number | undefined;
  paintsAt: (clientX: number, clientY: number) => SeenPaints | undefined;
}

let board: PipetteBoard | undefined;
// What gives up the pipette in use, undefined while there is none
let giveUp: (() => void) | undefined;

// From the window's right and bottom, how near the preview goes to the pointer's other side
const ROOM_RIGHT_PX = 220;
const ROOM_BOTTOM_PX = 60;

/**
 * setPipetteBoard
 *
 * Args:    reader: what reads the board at a point of the window, undefined when the board stops
 * Purpose: the pipette reads the board's canvas and its objects through it
 */
export function setPipetteBoard(reader: PipetteBoard | undefined): void {
  board = reader;
}

/**
 * isPicking
 *
 * Returns: whether the pipette is in use: Escape is then its own, not the panels'
 */
export const isPicking = (): boolean => giveUp !== undefined;

// What a click at a point of the window would take
function pickAt(x: number, y: number, layer: Element, follow: FollowOn | undefined): PipettePick {
  const elements = document.elementsFromPoint(x, y).filter((element) => element !== layer);
  const [top] = elements;
  const onBoard = top !== undefined && board?.host.contains(top) === true;
  const rgba = seenColour(
    elements,
    x,
    y,
    board && { host: board.host, rgba: () => board?.pixelAt(x, y) },
  );

  if (!follow) {
    return { rgba };
  }

  const object = onBoard ? board?.paintsAt(x, y) : swatchPaints(top);
  return {
    rgba,
    variable: variablePicked({ rgba, object }, boardVariables.all(), {
      page: follow.page,
      paints: boardPaints,
    }),
  };
}

// The colour of the board an interface's swatch stands for
function swatchPaints(element: Element | undefined): SeenPaints | undefined {
  const paint = element instanceof HTMLElement ? element.dataset['paint'] : undefined;

  if (paint === undefined) {
    return undefined;
  }

  const body = { paint: Number(paint), row: 'own' as const };
  return { paints: [body], body };
}

/**
 * FollowOn
 *
 * Usage:  given when what is edited can follow a variable: the page shown, whose variables come
 *         first among those of one value.
 */
export interface FollowOn {
  page: number | undefined;
}

/**
 * pickColour
 *
 * Args:    follow: see FollowOn; left out where no variable can be followed (a variable's own value,
 *          a page's background): the colour alone is then taken
 * Returns: what the next click of the window took, undefined when the person gave up (Escape)
 */
export function pickColour(follow?: FollowOn): Promise<PipettePick | undefined> {
  giveUp?.();

  return new Promise((resolve) => {
    const layer = document.createElement('div');
    layer.className = 'pipette-layer';
    layer.dataset['testid'] = 'pipette-layer';
    const preview = makePreview();
    layer.append(preview.element);
    let frame: number | undefined;
    let pointer = { x: 0, y: 0 };
    // What the preview shows and where it was read: a click there takes it, read once
    let shown: { x: number; y: number; pick: PipettePick } | undefined;
    const listening = new AbortController();
    const { signal } = listening;

    const done = (pick: PipettePick | undefined): void => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
      }

      giveUp = undefined;
      listening.abort();
      layer.remove();
      resolve(pick);
    };
    giveUp = () => {
      done(undefined);
    };

    // Caught at the window, before the panels that close on a press outside them: the picker stays
    // open, and its swatches may be taken too
    const hold = (event: Event): void => {
      event.preventDefault();
      event.stopPropagation();
    };

    for (const name of ['pointerdown', 'pointerup', 'mousedown', 'contextmenu'] as const) {
      window.addEventListener(name, hold, { capture: true, signal });
    }

    window.addEventListener(
      'click',
      (event) => {
        hold(event);
        const { clientX: x, clientY: y } = event;
        done(shown?.x === x && shown.y === y ? shown.pick : pickAt(x, y, layer, follow));
      },
      { capture: true, signal },
    );
    window.addEventListener(
      'keydown',
      (event) => {
        // The board's keys are not for the pipette: Delete would take the selection away
        event.stopPropagation();

        if (event.key === 'Escape') {
          event.preventDefault();
          done(undefined);
        }
      },
      { capture: true, signal },
    );
    layer.addEventListener('pointermove', (event) => {
      // Whole pixels, as a click gives them
      pointer = { x: Math.floor(event.clientX), y: Math.floor(event.clientY) };
      frame ??= requestAnimationFrame(() => {
        frame = undefined;
        const { x, y } = pointer;

        if (shown?.x !== x || shown.y !== y) {
          shown = { x, y, pick: pickAt(x, y, layer, follow) };
          preview.show(shown);
        }
      });
    });
    layer.addEventListener('pointerleave', () => {
      if (frame !== undefined) {
        cancelAnimationFrame(frame);
        frame = undefined;
      }

      shown = undefined;
      preview.element.hidden = true;
    });
    document.body.append(layer);
  });
}

// The preview by the pointer: the colour a click would take, and the variable's name
function makePreview(): {
  element: HTMLElement;
  show: (at: { x: number; y: number; pick: PipettePick }) => void;
} {
  const element = document.createElement('div');
  element.className = 'pipette-preview';
  element.dataset['testid'] = 'pipette-preview';
  element.hidden = true;
  const chip = document.createElement('span');
  chip.className = 'pipette-chip';
  const name = document.createElement('span');
  name.className = 'pipette-name';
  element.append(chip, name);

  return {
    element,
    show: ({ x, y, pick }) => {
      const { rgba, variable } = pick;
      chip.style.background =
        variable?.colour === undefined
          ? `#${(rgba >>> 8).toString(16).padStart(6, '0')}`
          : boardPaints.css(FILL_ROW, variable.colour);
      name.textContent = variable?.name ?? '';
      name.hidden = variable === undefined;
      // On the pointer's other side near the window's edges
      const left = x > window.innerWidth - ROOM_RIGHT_PX;
      const over = y > window.innerHeight - ROOM_BOTTOM_PX;
      element.style.transform = `translate(${String(x + (left ? -14 : 14))}px, ${String(y + (over ? -14 : 14))}px) translate(${left ? '-100%' : '0'}, ${over ? '-100%' : '0'})`;
      element.hidden = false;
    },
  };
}
