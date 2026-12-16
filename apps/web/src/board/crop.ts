// The crop of a picture on the board (docs/specs/inspector-looks.md, item 5): the whole picture faint
// around its box, the part the box shows over it in full. A drag moves the picture, the wheel zooms it
// from 100 to 800 % about the box's middle, the arrows move it too; Enter, or a press outside, keeps
// it, Escape does not. Drawn by the page over the canvas rather than by the engine, so that the board
// itself changes once, when it is kept. Fetched when first opened.
import { SHAPE_ELLIPSE } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { cornersIn } from '@applied/contracts/corners';
import { drawnLook, outline } from '@applied/contracts/look';
import {
  CROP_PLACES,
  FLIP_ACROSS,
  FLIP_DOWN,
  MAX_CROP_ZOOM,
  parseStyle,
  type Crop,
} from '@applied/contracts/style-more';
import { boardToScreen, type View, type Viewport } from './camera.js';
import './crop.css';

/** The crop of a picture never cropped: covering its box, from its middle. */
export const WHOLE_CROP: Crop = { x: CROP_PLACES / 2, y: CROP_PLACES / 2, zoom: 100 };

// A wheel's notch makes the picture about a tenth larger
const WHEEL = 0.001;

/**
 * cropSize
 *
 * Args:    width, height: a box's; ratio: its picture's width over its height, undefined for a picture
 *          stretched over its box, as a picture's own brick is; zoom: the crop's, in percent
 * Returns: the sides of the whole picture, in the box's units
 */
export function cropSize(
  width: number,
  height: number,
  ratio: number | undefined,
  zoom: number,
): { width: number; height: number } {
  const wide = ratio === undefined ? width : Math.max(width, height * ratio);
  const tall = ratio === undefined ? height : wide / ratio;

  return { width: (wide * zoom) / 100, height: (tall * zoom) / 100 };
}

/**
 * cropMoved
 *
 * Args:    crop: a crop; dx, dy: how far the picture is dragged, in the box's units; box, whole: the
 *          box's sides and the whole picture's
 * Returns: the crop it has then, the picture never leaving the box uncovered
 */
export function cropMoved(
  crop: Crop,
  dx: number,
  dy: number,
  box: { width: number; height: number },
  whole: { width: number; height: number },
): Crop {
  // The picture's start is as far before the box's as its place is of what hangs over
  const along = (place: number, by: number, over: number): number =>
    over <= 0 ? place : Math.min(CROP_PLACES, Math.max(0, place - (by / over) * CROP_PLACES));

  return {
    x: along(crop.x, dx, whole.width - box.width),
    y: along(crop.y, dy, whole.height - box.height),
    zoom: crop.zoom,
  };
}

/**
 * cropZoomed
 *
 * Args:    crop: a crop; zoom: the zoom it takes, held within its range; sizeOf: the whole picture's
 *          sides at a zoom; box: the box's sides
 * Returns: the crop at that zoom, what is in the middle of the box staying there when it can
 */
export function cropZoomed(
  crop: Crop,
  zoom: number,
  sizeOf: (zoom: number) => { width: number; height: number },
  box: { width: number; height: number },
): Crop {
  const held = Math.min(MAX_CROP_ZOOM, Math.max(100, zoom));
  const before = sizeOf(crop.zoom);
  const after = sizeOf(held);
  const along = (place: number, side: number, from: number, to: number): number => {
    const middle = ((from - side) * (place / CROP_PLACES) + side / 2) / from;
    const over = to - side;
    return over <= 1e-6
      ? CROP_PLACES / 2
      : Math.min(CROP_PLACES, Math.max(0, ((middle * to - side / 2) / over) * CROP_PLACES));
  };

  return {
    x: along(crop.x, box.width, before.width, after.width),
    y: along(crop.y, box.height, before.height, after.height),
    zoom: held,
  };
}

/**
 * openCrop
 *
 * Args:
 *   - host:   the element the canvas fills; canvas: given the keyboard back once closed
 *   - fields: the picture's brick, or the box it fills; url: its picture
 *   - ratio:  its picture's width over its height, undefined when it is stretched over its brick
 *   - place:  the view and the viewport now
 *   - keep:   called with the crop chosen, when it is kept
 *
 * Returns: what closes it without keeping it
 */
export function openCrop({
  host,
  canvas,
  fields,
  url,
  ratio,
  place,
  keep,
}: {
  host: HTMLElement;
  canvas: HTMLCanvasElement;
  fields: BrickFields;
  url: string;
  ratio: number | undefined;
  place: () => { view: View; viewport: Viewport };
  keep: (crop: Crop) => void;
}): () => void {
  const { width, height } = fields;
  const style = parseStyle(fields.styleMore);
  const mirrorX = ((style.flip ?? 0) & FLIP_ACROSS) === 0 ? 1 : -1;
  const mirrorY = ((style.flip ?? 0) & FLIP_DOWN) === 0 ? 1 : -1;
  const turn = fields.angle * 2 * Math.PI;
  const sizeOf = (zoom: number): { width: number; height: number } =>
    cropSize(width, height, ratio, zoom);
  let crop = style.crop ?? WHOLE_CROP;
  let scale = 1;

  const layer = document.createElement('div');
  layer.className = 'crop';
  layer.tabIndex = 0;
  layer.setAttribute('role', 'application');
  layer.setAttribute('aria-label', 'Crop: drag or arrows to move, wheel or + and − to zoom');
  const box = document.createElement('div');
  box.className = 'crop-box';
  const picture = (className: string): HTMLImageElement => {
    const image = document.createElement('img');
    image.className = className;
    image.src = url;
    image.alt = '';
    image.draggable = false;
    return image;
  };
  const faint = picture('crop-whole');
  const hole = document.createElement('div');
  hole.className = 'crop-hole';
  const shown = picture('crop-shown');
  hole.append(shown);
  box.append(faint, hole);
  const readout = document.createElement('output');
  readout.className = 'crop-zoom';
  layer.append(box, readout);

  const draw = (): void => {
    const { view, viewport } = place();
    const corner = boardToScreen(view, viewport, fields);
    const whole = sizeOf(crop.zoom);
    scale = view.scale;
    box.style.left = `${String(corner.x)}px`;
    box.style.top = `${String(corner.y)}px`;
    box.style.width = `${String(width * scale)}px`;
    box.style.height = `${String(height * scale)}px`;
    box.style.transform = `rotate(${String(fields.angle)}turn) scale(${String(mirrorX)}, ${String(mirrorY)})`;

    for (const image of [faint, shown]) {
      image.style.width = `${String(whole.width * scale)}px`;
      image.style.height = `${String(whole.height * scale)}px`;
      image.style.left = `${String((-(whole.width - width) * crop.x * scale) / CROP_PLACES)}px`;
      image.style.top = `${String((-(whole.height - height) * crop.y * scale) / CROP_PLACES)}px`;
    }

    const look = drawnLook(fields.shape, fields.look ?? 0);
    const radii = style.corners
      ? cornersIn(width, height, style.corners)
      : [look === undefined ? (fields.shape === 0 ? 8 : 0) : outline(fields, look).radius];
    hole.style.borderRadius =
      fields.shape === SHAPE_ELLIPSE
        ? '50%'
        : radii.map((radius) => `${String(radius * scale)}px`).join(' ');
    readout.textContent = `${String(Math.round(crop.zoom))} %`;
    readout.style.left = `${String(corner.x + (width * scale) / 2)}px`;
    readout.style.top = `${String(corner.y + height * scale + 10)}px`;
  };
  const zoom = (to: number): void => {
    crop = cropZoomed(crop, to, sizeOf, { width, height });
    draw();
  };
  // A move on the screen, in the picture's own frame: turned back, then mirrored
  const move = (dx: number, dy: number): void => {
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    crop = cropMoved(
      crop,
      ((dx * cos + dy * sin) * mirrorX) / scale,
      ((dy * cos - dx * sin) * mirrorY) / scale,
      { width, height },
      sizeOf(crop.zoom),
    );
    draw();
  };

  let open = true;
  const close = (kept: boolean): void => {
    if (!open) {
      return;
    }

    open = false;
    window.removeEventListener('resize', draw);
    layer.remove();
    canvas.focus();

    if (kept) {
      keep({ x: Math.round(crop.x), y: Math.round(crop.y), zoom: Math.round(crop.zoom) });
    }
  };

  let dragged: { x: number; y: number } | undefined;
  layer.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    layer.focus();

    if (event.target === layer) {
      close(true);
    } else {
      dragged = { x: event.clientX, y: event.clientY };
      layer.setPointerCapture(event.pointerId);
    }
  });
  layer.addEventListener('pointermove', (event) => {
    if (dragged) {
      move(event.clientX - dragged.x, event.clientY - dragged.y);
      dragged = { x: event.clientX, y: event.clientY };
    }
  });
  const drop = (): void => {
    dragged = undefined;
  };
  layer.addEventListener('pointerup', drop);
  layer.addEventListener('pointercancel', drop);
  layer.addEventListener('contextmenu', (event) => {
    event.preventDefault();
  });
  layer.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const pixels = event.deltaMode === 0 ? event.deltaY : event.deltaY * 33;
      zoom(crop.zoom * Math.exp(-pixels * WHEEL));
    },
    { passive: false },
  );
  layer.addEventListener('keydown', (event) => {
    const by = event.shiftKey ? 10 : 1;
    const steps: Partial<Record<string, () => void>> = {
      Enter: () => {
        close(true);
      },
      Escape: () => {
        close(false);
      },
      ArrowLeft: () => {
        move(-by, 0);
      },
      ArrowRight: () => {
        move(by, 0);
      },
      ArrowUp: () => {
        move(0, -by);
      },
      ArrowDown: () => {
        move(0, by);
      },
      '+': () => {
        zoom(crop.zoom * 1.1);
      },
      '-': () => {
        zoom(crop.zoom / 1.1);
      },
    };
    const step = steps[event.key];

    if (step) {
      event.preventDefault();
      step();
    }

    // The board's keys wait until it is closed
    event.stopPropagation();
  });
  // The keyboard taken elsewhere, as by the panel: kept, as a text left is
  layer.addEventListener('blur', () => {
    close(true);
  });
  window.addEventListener('resize', draw);

  draw();
  host.append(layer);
  layer.focus();

  return () => {
    close(false);
  };
}
