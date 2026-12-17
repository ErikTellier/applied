// The colour seen at a point of the window, for the pipette (docs/specs/variables-and-prefabs.md,
// item 8): what lies there from the top down, each laid over what is under it until nothing shows
// through. The board gives its pixel; an icon its line's or its fill's colour, a picture its pixel,
// any other element its background, the linear gradients worked out (the picker's own square and
// bars, a fill's swatch). A web page cannot read its own pixels, so what is not one of those is left
// out, and what lies under it is given: the interface's letters, borders, shadows and the knobs of
// its sliders, and a radial gradient's swatch.

/** A colour being laid over others: its channels times its opacity, 0 to 255, and its opacity. */
interface Laid {
  r: number;
  g: number;
  b: number;
  a: number;
}

// Past this opacity, what is under is not looked for
const SOLID = 0.996;

/**
 * cssColour
 *
 * Args:    value: a colour as the browser computes it: `rgb()`, `rgba()` or `color(srgb …)`
 * Returns: it as 0xRRGGBBAA, undefined for what is no colour ("none", a gradient)
 */
export function cssColour(value: string): number | undefined {
  const [, kind, inside] = /^(rgba?|color)\(([^)]+)\)/.exec(value) ?? [];
  const parts = inside?.split(/[\s,/]+/).filter(Boolean) ?? [];
  const wide = kind === 'color';

  if (wide && parts.shift() !== 'srgb') {
    return undefined;
  }

  const [r, g, b, a = 1] = parts.map(Number);

  if (r === undefined || g === undefined || b === undefined || Number.isNaN(r + g + b + a)) {
    return undefined;
  }

  const channel = (part: number): number =>
    Math.min(255, Math.max(0, Math.round(wide ? part * 255 : part)));
  return ((channel(r) << 24) | (channel(g) << 16) | (channel(b) << 8) | Math.round(a * 255)) >>> 0;
}

/**
 * seenColour
 *
 * Args:    elements: those at the point, from the top down; x, y: the point, in the window's CSS
 *          pixels; board: the element the board is drawn in, and the colour it draws there
 * Returns: the colour seen, 0xRRGGBBFF
 */
export function seenColour(
  elements: readonly Element[],
  x: number,
  y: number,
  board?: { host: Element; rgba: () => number | undefined },
): number {
  const seen: Laid = { r: 0, g: 0, b: 0, a: 0 };

  for (const element of elements) {
    if (seen.a >= SOLID) {
      break;
    }

    if (board?.host.contains(element)) {
      const drawn = board.rgba();

      if (drawn !== undefined) {
        layUnder(seen, drawn, 1);
        break;
      }

      continue;
    }

    const opacity = opacityOf(element);

    for (const rgba of coloursOf(element, x, y)) {
      layUnder(seen, rgba, opacity);
    }
  }

  // The window is white under everything
  layUnder(seen, 0xffffffff, 1);
  return (
    ((Math.round(seen.r) << 24) | (Math.round(seen.g) << 16) | (Math.round(seen.b) << 8) | 0xff) >>>
    0
  );
}

// A colour put under those laid already
function layUnder(seen: Laid, rgba: number, opacity: number): void {
  const a = ((rgba & 0xff) / 255) * opacity * (1 - seen.a);
  seen.r += (rgba >>> 24) * a;
  seen.g += ((rgba >>> 16) & 0xff) * a;
  seen.b += ((rgba >>> 8) & 0xff) * a;
  seen.a += a;
}

// How much of an element shows: its opacity and those of what holds it
function opacityOf(element: Element): number {
  let opacity = 1;

  for (let at: Element | null = element; at; at = at.parentElement) {
    const own = Number.parseFloat(getComputedStyle(at).opacity);
    opacity *= Number.isNaN(own) ? 1 : own;
  }

  return opacity;
}

// What an element itself draws at the point, from the top down
function coloursOf(element: Element, x: number, y: number): number[] {
  const style = getComputedStyle(element);

  // A part of an icon is met on what it paints alone: its line, else its fill
  if (typeof SVGGeometryElement !== 'undefined' && element instanceof SVGGeometryElement) {
    const at = element.getScreenCTM()?.inverse();
    const onLine =
      at !== undefined && element.isPointInStroke(new DOMPoint(x, y).matrixTransform(at));
    const paint = cssColour(onLine && style.stroke !== 'none' ? style.stroke : style.fill);
    return paint === undefined ? [] : [paint];
  }

  const background = cssColour(style.backgroundColor);
  const gradients = gradientColours(style.backgroundImage, element.getBoundingClientRect(), x, y);
  const picture =
    element instanceof HTMLImageElement ? pictureColour(element, style, x, y) : undefined;
  return [picture, ...gradients, background].filter((rgba) => rgba !== undefined);
}

// A CSS list cut at its commas, those within brackets left
const listOf = (text: string): string[] => text.split(/,(?![^()]*(?:\([^()]*\)[^()]*)*\))/);

// The angle of each side a gradient may go to, in degrees from the top, clockwise
const SIDES: Record<string, number> = {
  'to top': 0,
  'to right': 90,
  'to bottom': 180,
  'to left': 270,
};

/**
 * gradientColours
 *
 * Args:    image: a background-image as the browser computes it; box: its element's; x, y: a point
 * Returns: the colour of each of its linear gradients there, 0xRRGGBBAA, the top one first; what is
 *          no linear gradient left out
 */
export function gradientColours(
  image: string,
  box: { left: number; top: number; width: number; height: number },
  x: number,
  y: number,
): number[] {
  return listOf(image).flatMap((layer) => {
    const inside = /^\s*linear-gradient\((.*)\)\s*$/.exec(layer)?.[1];

    if (inside === undefined) {
      return [];
    }

    const parts = listOf(inside).map((part) => part.trim());
    const first = parts[0] ?? '';
    const angle =
      SIDES[first] ?? (/^-?[\d.]+deg$/.test(first) ? Number.parseFloat(first) : undefined);
    const stops = (angle === undefined ? parts : parts.slice(1)).map((part) => ({
      rgba: cssColour(part),
      place: /\)\s+(-?[\d.]+)%$/.exec(part)?.[1],
    }));
    // Along the gradient's line, which is as long as the box is across it (CSS Images, 3.1)
    const turn = ((angle ?? 180) * Math.PI) / 180;
    const [across, up] = [Math.sin(turn), Math.cos(turn)];
    const length = Math.abs(box.width * across) + Math.abs(box.height * up);
    const along = (x - box.left - box.width / 2) * across - (y - box.top - box.height / 2) * up;
    const at = length === 0 ? 0 : along / length + 0.5;
    const places = stops.map(({ place }, i) =>
      place === undefined ? i / Math.max(1, stops.length - 1) : Number(place) / 100,
    );
    const next = places.findIndex((place) => place >= at);
    const to = next < 0 ? stops.length - 1 : next;
    const from = next < 0 ? to : Math.max(0, next - 1);
    const a = stops[from]?.rgba;
    const b = stops[to]?.rgba;

    if (a === undefined || b === undefined) {
      return [];
    }

    const start = places[from] ?? 0;
    const span = (places[to] ?? 0) - start;
    return [mixed(a, b, span > 0 ? (at - start) / span : 1)];
  });
}

// Two colours mixed, each by how much of it shows
function mixed(a: number, b: number, share: number): number {
  const [alphaA, alphaB] = [(a & 0xff) * (1 - share), (b & 0xff) * share];
  const alpha = alphaA + alphaB;
  const channel = (shift: number): number =>
    alpha === 0
      ? 0
      : Math.round((((a >>> shift) & 0xff) * alphaA + ((b >>> shift) & 0xff) * alphaB) / alpha);
  return ((channel(24) << 24) | (channel(16) << 16) | (channel(8) << 8) | Math.round(alpha)) >>> 0;
}

// One pixel, to read a picture's
let reader: CanvasRenderingContext2D | null | undefined;

// The pixel of a picture at a point, where it lies in its box (object-fit, centred)
function pictureColour(
  image: HTMLImageElement,
  style: CSSStyleDeclaration,
  x: number,
  y: number,
): number | undefined {
  const box = image.getBoundingClientRect();
  const { naturalWidth, naturalHeight } = image;

  if (naturalWidth === 0 || naturalHeight === 0 || box.width === 0 || box.height === 0) {
    return undefined;
  }

  const across = box.width / naturalWidth;
  const down = box.height / naturalHeight;
  const fit = style.objectFit;
  const scale =
    fit === 'contain' ? Math.min(across, down) : fit === 'cover' ? Math.max(across, down) : 0;
  const sx = (x - box.left - box.width / 2) / (scale || across) + naturalWidth / 2;
  const sy = (y - box.top - box.height / 2) / (scale || down) + naturalHeight / 2;

  if (sx < 0 || sy < 0 || sx >= naturalWidth || sy >= naturalHeight) {
    return undefined;
  }

  if (reader === undefined) {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    reader = canvas.getContext('2d', { willReadFrequently: true });
  }

  try {
    reader?.clearRect(0, 0, 1, 1);
    reader?.drawImage(image, Math.floor(sx), Math.floor(sy), 1, 1, 0, 0, 1, 1);
    const [r = 0, g = 0, b = 0, a = 0] = reader?.getImageData(0, 0, 1, 1).data ?? [];
    return ((r << 24) | (g << 16) | (b << 8) | a) >>> 0;
  } catch {
    // A picture the page may not read: what is under it is given
    return undefined;
  }
}
