// The client of the API: the only place of the front that calls it, or names its URLs.
import type { Rect } from '../board/rect.js';

declare global {
  interface Window {
    /** GET /v1/board, asked for by index.html's bootstrap before this code is loaded. */
    boardDescription?: Promise<Response> | undefined;
    /** The preview atlas of the version the bootstrap's description named, fetched and decoded
     * by it: its path and image. */
    boardPreview?: Promise<{ path: string; image: ImageBitmap } | undefined> | undefined;
  }
}

/**
 * ChunkPlace
 *
 * Usage:  a non-empty chunk of the board, as the description lists it.
 * Fields: cx, cy: its place (16 384 units a side); count: its squares
 */
export interface ChunkPlace {
  cx: number;
  cy: number;
  count: number;
}

/**
 * PreviewPlace
 *
 * Usage:  where the preview atlas lies: chunk (cx, cy)'s tile at its top-left, columns × rows
 * tiles of 256 px, one a chunk.
 */
export interface PreviewPlace {
  cx: number;
  cy: number;
  columns: number;
  rows: number;
}

/**
 * BoardDescription
 *
 * Usage:  the body of GET /v1/board for a board with squares (docs/specs/engine-optimisation.md).
 * Fields: version (names its chunks and preview), count, bounds (the squares' extents), chunks
 * (row by row, the drawing order), preview (the atlas's place)
 */
export interface BoardDescription {
  version: number;
  count: number;
  bounds: Rect;
  chunks: ChunkPlace[];
  preview: PreviewPlace;
}

/**
 * fetchDescription
 *
 * Args:    signal: aborts the request when the page goes
 * Returns: the board's description, or null for an empty board; throws when the API is
 * unreachable, answers an error or a body of another shape
 * Purpose: the first call takes the request index.html's bootstrap already made; a later one
 * (a retry) asks again
 */
export async function fetchDescription(signal: AbortSignal): Promise<BoardDescription | null> {
  const bootstrapped = window.boardDescription;
  window.boardDescription = undefined;
  const response = await (bootstrapped ?? fetch('/v1/board', { signal }));

  if (!response.ok) {
    throw new Error(`GET /v1/board answered ${String(response.status)}`);
  }

  return parseDescription(await response.json());
}

/**
 * chunkUrl, previewUrl
 *
 * Args:    version: the board's; cx, cy: the chunk
 * Returns: where the chunk's squares, or the board's preview atlas, are read
 */
export function chunkUrl(version: number, cx: number, cy: number): string {
  return `/v1/board/${String(version)}/chunks/${String(cx)}/${String(cy)}`;
}

export function previewUrl(version: number): string {
  return `/v1/board/${String(version)}/preview.png`;
}

/**
 * fetchPreview
 *
 * Args:    version: the board's; signal: aborts the request when the page goes
 * Returns: the version's preview atlas, decoded (off the main thread); throws when the API is
 * unreachable or answers an error
 * Purpose: the first call takes the image index.html's bootstrap already fetched and decoded,
 * when it is of this version; otherwise, or later, asks again
 */
export async function fetchPreview(version: number, signal: AbortSignal): Promise<ImageBitmap> {
  const bootstrapped = window.boardPreview;
  window.boardPreview = undefined;
  const url = previewUrl(version);
  const early = await bootstrapped?.catch(() => undefined);

  if (early?.path === url) {
    return early.image;
  }

  early?.image.close();
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  return createImageBitmap(await response.blob());
}

/**
 * parseDescription
 *
 * Args:    body: the JSON of GET /v1/board
 * Returns: the description, null for `{ count: 0 }`; throws for any other shape
 */
export function parseDescription(body: unknown): BoardDescription | null {
  if (!isRecord(body)) {
    throw new Error('GET /v1/board answered a body of another shape.');
  }

  if (body['count'] === 0) {
    return null;
  }

  const { version, count, bounds, chunks, preview } = body;

  if (
    !isInteger(version) ||
    !isInteger(count) ||
    !isRecord(bounds) ||
    !['minX', 'minY', 'maxX', 'maxY'].every((side) => Number.isFinite(bounds[side])) ||
    !Array.isArray(chunks) ||
    !chunks.every(
      (chunk) =>
        isRecord(chunk) &&
        isInteger(chunk['cx']) &&
        isInteger(chunk['cy']) &&
        isInteger(chunk['count']),
    ) ||
    !isRecord(preview) ||
    !['cx', 'cy', 'columns', 'rows'].every((field) => isInteger(preview[field]))
  ) {
    throw new Error('GET /v1/board answered a body of another shape.');
  }

  return body as unknown as BoardDescription;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isInteger(value: unknown): value is number {
  return Number.isInteger(value);
}
