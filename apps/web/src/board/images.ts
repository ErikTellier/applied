// Pictures added to the board (docs/specs/images.md): which files are pictures, the size a
// picture takes on the board, where several land (in a row, 24 units apart, centred on the point),
// their pixel size read in the page before the upload (so the grey box waiting for the picture
// has its final size), and the upload itself, with its progress, to POST /v1/images. The bricks'
// creation, the waiting boxes and the messages are the engine's (board-engine.ts) and the
// uploads layer's (uploads-layer.ts); this module holds what can be tested without a page.
import { CROP_PLACES, type Crop } from '@applied/contracts/style-more';
import {
  ALIGN_CENTER,
  BORDER_NONE,
  COLOR_INK,
  hasImageFill,
  MAX_BRICK_SIDE,
  MAX_USUAL_SIDE,
  MIN_BRICK_SIDE,
  MIN_SIDE,
  ORDER_TOP,
  NO_IMAGE,
  SHAPE_IMAGE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import { apiAddress } from '../api/versions.js';
import type { Point } from './camera.js';

/** The widest a picture lands, in board units: a 4K capture does not cover the view. */
export const IMAGE_MAX_WIDTH = 800;
/** Between the pictures of one paste or drop, in board units. */
export const IMAGE_GAP = 24;
/** The largest file the server takes (its MAX_IMAGE_BYTES). */
export const MAX_IMAGE_BYTES = 20 * 1024 * 1024;
/** The long side the server draws an SVG at, in pixels. */
export const SVG_SIDE = 2048;
/** The types the server decodes. */
export const IMAGE_TYPES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
];

/**
 * isImageFile
 *
 * Args:    file: a file pasted or dropped (its type, and its name for a type the system left out)
 * Returns: whether the server can take it as a picture
 * Purpose: another file is refused with "Only images can be added"
 */
export function isImageFile(file: { type: string; name: string }): boolean {
  if (file.type !== '') {
    return IMAGE_TYPES.includes(file.type);
  }

  return /\.(png|jpe?g|webp|gif|svg)$/i.test(file.name);
}

/**
 * boardSize
 *
 * Args:    width, height: the picture's size in pixels
 * Returns: its size on the board: a unit a pixel, at most IMAGE_MAX_WIDTH wide and MAX_USUAL_SIDE
 *          a side, at least MIN_BRICK_SIDE a side (a tiny icon grown), its proportions kept but
 *          where a side would pass both limits
 * Purpose: the size a picture lands at (docs/specs/images.md, functionality 2)
 */
export function boardSize(width: number, height: number): { width: number; height: number } {
  const w = Math.max(width, 1);
  const h = Math.max(height, 1);
  const down = Math.min(1, IMAGE_MAX_WIDTH / w, MAX_USUAL_SIDE / h);
  const up = Math.max(1, MIN_BRICK_SIDE / (w * down), MIN_BRICK_SIDE / (h * down));
  const fit = (side: number): number =>
    Math.min(Math.max(Math.round(side * down * up), MIN_BRICK_SIDE), MAX_USUAL_SIDE);

  return { width: fit(w), height: fit(h) };
}

/**
 * proportioned
 *
 * Args:    width: the picture's width on the board; pixelWidth, pixelHeight: its file's size
 * Returns: its size in its file's proportions, its width kept where the height fits the limits
 *          (else the height at the limit, and the width following it)
 * Purpose: the inspector's "Original proportions"
 */
export function proportioned(
  width: number,
  pixelWidth: number,
  pixelHeight: number,
): { width: number; height: number } {
  const ratio = pixelHeight / pixelWidth;
  const clamp = (side: number): number =>
    Math.min(Math.max(Math.round(side), MIN_SIDE), MAX_BRICK_SIDE);
  const height = clamp(width * ratio);

  return height === Math.round(width * ratio)
    ? { width, height }
    : { width: clamp(height / ratio), height };
}

/**
 * pictureSpan
 *
 * Args:    width, height: a box's; ratio: its picture's width over its height, undefined while
 *          unknown; contain: whether the picture is shown whole, else covering the box; zoom: how
 *          much larger than that it is (docs/specs/inspector-looks.md, item 5), 1 when left out
 * Returns: the share of the picture's width and height the box's sides span, centred: at most 1
 *          each when it covers the box (the rest cropped), at least 1 each when it is contained
 *          (the fill's colour around it)
 * Purpose: a picture as a box's fill keeps its proportions (docs/specs/shadow-and-image-fill.md)
 */
export function pictureSpan(
  width: number,
  height: number,
  ratio: number | undefined,
  contain: boolean,
  zoom = 1,
): { x: number; y: number } {
  const wider = ratio === undefined ? 1 : width / height / ratio;

  return wider > 1 === contain
    ? { x: wider / zoom, y: 1 / zoom }
    : { x: 1 / zoom, y: 1 / wider / zoom };
}

/** The whole of a picture's sides. */
export const WHOLE_SPAN: { readonly x: number; readonly y: number } = { x: 1, y: 1 };

/**
 * PicturePart
 *
 * Usage:  the part of a picture its box shows (docs/specs/inspector-looks.md, items 5 and 6): its
 *         centre and its sides, as shares of the picture's, and the FLIP_ bits it is mirrored by.
 */
export interface PicturePart {
  centreX: number;
  centreY: number;
  x: number;
  y: number;
  flip: number;
}

/**
 * cropCentre
 *
 * Args:    place: a crop's along an axis, 0 to CROP_PLACES; span: the share of the picture the box
 *          spans along it
 * Returns: where the box's centre lies in the picture, as a share: from the picture's start at the
 *          box's, to its end at the box's
 */
export function cropCentre(place: number, span: number): number {
  return 0.5 + (place / CROP_PLACES - 0.5) * (1 - span);
}

/**
 * setPart
 *
 * Args:    part: the part to write, so none is made a frame; span: the shares of the picture the box
 *          spans; crop: the picture's, undefined for its middle; flip: FLIP_ bits
 * Returns: the part
 */
export function setPart(
  part: PicturePart,
  span: { readonly x: number; readonly y: number },
  crop: Crop | undefined,
  flip: number,
): PicturePart {
  part.x = span.x;
  part.y = span.y;
  part.centreX = cropCentre(crop?.x ?? CROP_PLACES / 2, span.x);
  part.centreY = cropCentre(crop?.y ?? CROP_PLACES / 2, span.y);
  part.flip = flip;

  return part;
}

/**
 * placeImages
 *
 * Args:    sizes: the pictures' sizes on the board, in order; at: the point (the view's centre
 *          for a paste, the drop's point)
 * Returns: each picture's top-left corner: in one row IMAGE_GAP apart, the row centred on the
 *          point, each picture centred on the row's line
 * Purpose: where the pictures of one paste or drop land
 */
export function placeImages(
  sizes: readonly { width: number; height: number }[],
  at: Point,
): Point[] {
  const total =
    sizes.reduce((sum, size) => sum + size.width, 0) + IMAGE_GAP * Math.max(sizes.length - 1, 0);
  let x = at.x - total / 2;

  return sizes.map((size) => {
    const corner = { x: Math.round(x), y: Math.round(at.y - size.height / 2) };
    x += size.width + IMAGE_GAP;
    return corner;
  });
}

/**
 * pixelSize
 *
 * Args:    file: a picture's file
 * Returns: its size in pixels as the server will read it (an SVG drawn at SVG_SIDE on its long
 *          side), or undefined when the page cannot read it (the server then decides)
 * Purpose: the waiting box at the picture's final size, before the upload ends
 */
export async function pixelSize(
  file: Blob,
): Promise<{ width: number; height: number } | undefined> {
  try {
    if (file.type === 'image/svg+xml') {
      const url = URL.createObjectURL(file);

      try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const long = Math.max(image.naturalWidth, image.naturalHeight, 1);
        return {
          width: Math.max(1, Math.round((image.naturalWidth * SVG_SIDE) / long)),
          height: Math.max(1, Math.round((image.naturalHeight * SVG_SIDE) / long)),
        };
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    const bitmap = await createImageBitmap(file);
    const size = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return size;
  } catch {
    return undefined;
  }
}

/**
 * imageBrick
 *
 * Args:    hash: the picture's; at: its top-left corner; size: its size on the board
 * Returns: the picture's brick: no text, no fill, no border (Border sets one), on top of the
 *          board, not turned
 * Purpose: the brick created once the server has the picture
 */
export function imageBrick(
  hash: string,
  at: Point,
  size: { width: number; height: number },
): BrickFields {
  return {
    locked: false,
    image: hash,
    x: at.x,
    y: at.y,
    width: size.width,
    height: size.height,
    fill: 0,
    color: COLOR_INK,
    border: BORDER_NONE,
    dashed: false,
    text: '',
    textSize: 1,
    align: ALIGN_CENTER,
    shape: SHAPE_IMAGE,
    handSized: false,
    points: '',
    order: ORDER_TOP,
    groups: [],
    angle: 0,
  };
}

/** The fill of a picture the server does not keep: grey, as a box waiting for its picture. */
const UNAVAILABLE_FILL = 1;

/**
 * unavailableImage
 *
 * Args:    fields: a picture's brick, pasted from a page of another server
 * Returns: a grey box in its place, "Image unavailable" in it (the picture's bytes are not
 *          carried by the clipboard, docs/specs/images.md)
 * Purpose: a paste that still lands when the server lacks the picture
 */
export function unavailableImage(fields: BrickFields): BrickFields {
  // A box filled with it keeps everything but its picture (docs/specs/shadow-and-image-fill.md)
  if (hasImageFill(fields.shape)) {
    return { ...fields, image: NO_IMAGE, imageFit: 0 };
  }

  return {
    ...fields,
    shape: SHAPE_RECTANGLE,
    image: NO_IMAGE,
    fill: UNAVAILABLE_FILL,
    border: BORDER_NONE,
    text: 'Image unavailable',
  };
}

/** The server's answer to an upload: the picture's hash, size in pixels and average colour. */
export interface Uploaded {
  hash: string;
  width: number;
  height: number;
  average: number;
}

/**
 * uploadImage
 *
 * Args:    file: the picture's file; onProgress: told the share sent, 0 to 1
 * Returns: the server's answer; rejected with the server's message (or a network's) on failure
 * Purpose: POST /v1/images with the file's bytes, type and name (percent-encoded in
 *          X-Image-Name); by XMLHttpRequest, whose upload reports its progress
 */
export function uploadImage(file: File, onProgress: (share: number) => void): Promise<Uploaded> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('POST', '/v1/images');
    request.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    request.setRequestHeader('X-Image-Name', encodeURIComponent(file.name));
    request.responseType = 'json';
    request.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress(event.loaded / event.total);
      }
    };
    request.onload = () => {
      const body = request.response as Partial<Uploaded> & { message?: unknown };

      if (
        request.status === 200 &&
        typeof body.hash === 'string' &&
        typeof body.width === 'number' &&
        typeof body.height === 'number' &&
        typeof body.average === 'number'
      ) {
        resolve({ hash: body.hash, width: body.width, height: body.height, average: body.average });
        return;
      }

      reject(
        new Error(
          typeof body.message === 'string' ? body.message : 'The picture could not be uploaded.',
        ),
      );
    };
    request.onerror = () => {
      reject(new Error('The picture could not be uploaded: the server cannot be reached.'));
    };
    request.send(file);
  });
}

/** A picture's name, size in pixels and average colour, as the server keeps them. */
export interface ImageInfo {
  name: string;
  width: number;
  height: number;
  average: number;
}

/**
 * fetchImageInfo
 *
 * Args:    hash: the picture's
 * Returns: its name and size in pixels, or undefined when the server does not keep it
 * Purpose: the inspector's heading for a picture (GET /v1/images/{hash})
 */
export async function fetchImageInfo(hash: string): Promise<ImageInfo | undefined> {
  const response = await fetch(`/v1/images/${hash}`);

  if (!response.ok) {
    return undefined;
  }

  const body = (await response.json()) as Partial<ImageInfo>;

  return typeof body.name === 'string' &&
    typeof body.width === 'number' &&
    typeof body.height === 'number'
    ? { name: body.name, width: body.width, height: body.height, average: body.average ?? 0 }
    : undefined;
}

/**
 * originalUrl
 *
 * Args:    hash: the picture's
 * Returns: the address of the file as it was added
 * Purpose: the inspector's Download
 */
export function originalUrl(hash: string): string {
  return apiAddress(`/v1/images/${hash}/original`);
}
