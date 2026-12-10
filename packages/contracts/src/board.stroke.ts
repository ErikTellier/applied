// A stroke's points (docs/specs/pencil.md, Data and API): the line a person drew with the Pencil,
// kept with its brick (shape SHAPE_STROKE) as a few bytes, the same on both sides
// (crates/applied-contracts/src/stroke.rs) and checked by the shared fixtures. The points are
// normalised to the brick's box, so a stroke resized needs no rewrite: point i lies at
// box.x + x[i] / 65 535 × box.width. A header of four bytes (the format, the width's index, the
// kind, flags kept at 0), then five bytes a point: x, y (uint16, little-endian) and the pen's
// pressure (uint8, 0 to 255; a mouse's is worked out from its speed when it is drawn). In the
// changes' JSON the bytes travel as base64.

/** The format of the points this codec reads and writes. */
export const STROKE_FORMAT = 1;

/** The header's bytes. */
export const STROKE_HEADER_BYTES = 4;

/** The bytes of one point. */
export const STROKE_POINT_BYTES = 5;

/** The most points a stroke holds; a longer line is cut into several strokes. */
export const MAX_STROKE_POINTS = 1024;

/** The largest a stroke's points take, in bytes. */
export const MAX_STROKE_BYTES = STROKE_HEADER_BYTES + MAX_STROKE_POINTS * STROKE_POINT_BYTES;

/** The widths, by index (Thin, Medium, Thick): a pen's line at full pressure, in board units. */
export const STROKE_WIDTHS = [2, 4, 8] as const;

/** The width a stroke has by default, Medium. */
export const STROKE_MEDIUM = 1;

/** The kinds: a pen, or a highlighter (broad, see-through, square-ended). */
export const STROKE_PEN = 0;
export const STROKE_HIGHLIGHTER = 1;

/** How much broader a highlighter is than a pen of the same width. */
export const HIGHLIGHTER_SCALE = 3;

/** The steps a normalised coordinate takes. */
export const STROKE_STEPS = 65_535;

/**
 * StrokePoints
 *
 * Usage:  a stroke decoded: its width's index, its kind, and its points as columns, x and y from
 * 0 to 1 across the box, pressure from 0 to 1.
 */
export interface StrokePoints {
  width: number;
  kind: number;
  x: Float32Array<ArrayBuffer>;
  y: Float32Array<ArrayBuffer>;
  pressure: Float32Array<ArrayBuffer>;
}

/**
 * strokeRule
 *
 * Args:    bytes: a stroke's points, as received
 * Returns: why they are not a stroke's, or undefined: the format, the header's values, and a
 *          length of one to MAX_STROKE_POINTS whole points
 */
export function strokeRule(bytes: Uint8Array): string | undefined {
  if (bytes.length < STROKE_HEADER_BYTES + STROKE_POINT_BYTES || bytes.length > MAX_STROKE_BYTES) {
    return `not 1 to ${String(MAX_STROKE_POINTS)} points`;
  }

  if ((bytes.length - STROKE_HEADER_BYTES) % STROKE_POINT_BYTES !== 0) {
    return 'not whole points';
  }

  if (bytes[0] !== STROKE_FORMAT) {
    return `not points of format ${String(STROKE_FORMAT)}`;
  }

  if ((bytes[1] ?? 0) >= STROKE_WIDTHS.length || (bytes[2] ?? 0) > STROKE_HIGHLIGHTER) {
    return 'no such width or kind';
  }

  return undefined;
}

/**
 * encodeStroke
 *
 * Args:    stroke: a width's index, a kind and points from 0 to 1 (clamped), pressure from 0 to 1
 * Returns: its bytes
 * Purpose: throws when it holds no point or more than MAX_STROKE_POINTS
 */
export function encodeStroke(stroke: StrokePoints): Uint8Array<ArrayBuffer> {
  const count = stroke.x.length;

  if (count < 1 || count > MAX_STROKE_POINTS) {
    throw new RangeError(`A stroke holds 1 to ${String(MAX_STROKE_POINTS)} points.`);
  }

  const bytes = new Uint8Array(STROKE_HEADER_BYTES + count * STROKE_POINT_BYTES);
  const view = new DataView(bytes.buffer);
  bytes[0] = STROKE_FORMAT;
  bytes[1] = stroke.width;
  bytes[2] = stroke.kind;

  for (let i = 0; i < count; i++) {
    const at = STROKE_HEADER_BYTES + i * STROKE_POINT_BYTES;
    view.setUint16(at, quantise(stroke.x[i] ?? 0, STROKE_STEPS), true);
    view.setUint16(at + 2, quantise(stroke.y[i] ?? 0, STROKE_STEPS), true);
    view.setUint8(at + 4, quantise(stroke.pressure[i] ?? 0, 255));
  }

  return bytes;
}

/**
 * decodeStroke
 *
 * Args:    bytes: a stroke's points, as strokeRule accepts them
 * Returns: the stroke decoded
 */
export function decodeStroke(bytes: Uint8Array): StrokePoints {
  const count = Math.max(0, Math.floor((bytes.length - STROKE_HEADER_BYTES) / STROKE_POINT_BYTES));
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const stroke: StrokePoints = {
    width: bytes[1] ?? STROKE_MEDIUM,
    kind: bytes[2] ?? STROKE_PEN,
    x: new Float32Array(count),
    y: new Float32Array(count),
    pressure: new Float32Array(count),
  };

  for (let i = 0; i < count; i++) {
    const at = STROKE_HEADER_BYTES + i * STROKE_POINT_BYTES;
    stroke.x[i] = view.getUint16(at, true) / STROKE_STEPS;
    stroke.y[i] = view.getUint16(at + 2, true) / STROKE_STEPS;
    stroke.pressure[i] = view.getUint8(at + 4) / 255;
  }

  return stroke;
}

/**
 * strokeLook
 *
 * Args:    bytes: a stroke's points
 * Returns: its width's index and kind, read from the header alone
 */
export function strokeLook(bytes: Uint8Array): { width: number; kind: number } {
  return { width: bytes[1] ?? STROKE_MEDIUM, kind: bytes[2] ?? STROKE_PEN };
}

/**
 * withLook
 *
 * Args:    bytes: a stroke's points; width, kind: its new look (undefined keeps one)
 * Returns: a copy with that width and kind, its points unchanged
 */
export function withLook(
  bytes: Uint8Array,
  width?: number,
  kind?: number,
): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes);
  copy[1] = width ?? copy[1] ?? STROKE_MEDIUM;
  copy[2] = kind ?? copy[2] ?? STROKE_PEN;
  return copy;
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64_INDEX = new Map(Array.from(BASE64).map((character, i) => [character, i]));

/**
 * toBase64, fromBase64
 *
 * Usage:  bytes as the changes' JSON carries them (standard alphabet, padded), and back; fromBase64
 *         answers undefined for a string that is not base64. Written here, so the worker and the
 *         contracts' tests need no browser API.
 */
export function toBase64(bytes: Uint8Array): string {
  let out = '';

  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const triple = (a << 16) | (b << 8) | c;
    out += BASE64[(triple >>> 18) & 63] ?? '';
    out += BASE64[(triple >>> 12) & 63] ?? '';
    out += i + 1 < bytes.length ? (BASE64[(triple >>> 6) & 63] ?? '') : '=';
    out += i + 2 < bytes.length ? (BASE64[triple & 63] ?? '') : '=';
  }

  return out;
}

export function fromBase64(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (text.length % 4 !== 0) {
    return undefined;
  }

  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let out = 0;

  for (let i = 0; i < text.length; i += 4) {
    let triple = 0;

    for (let k = 0; k < 4; k++) {
      const character = text[i + k] ?? '';
      const last = i + 4 === text.length;

      if (character === '=' && last && k >= 4 - padding) {
        triple <<= 6;
        continue;
      }

      const value = BASE64_INDEX.get(character);

      if (value === undefined) {
        return undefined;
      }

      triple = (triple << 6) | value;
    }

    for (let k = 0; k < 3 && out < bytes.length; k++) {
      bytes[out] = (triple >>> (16 - 8 * k)) & 255;
      out += 1;
    }
  }

  return bytes;
}

// A value from 0 to 1, clamped, in `steps` steps
function quantise(value: number, steps: number): number {
  return Math.round(Math.min(Math.max(value, 0), 1) * steps);
}
