// The client of the API: the only place of the front that calls it, or names its URLs.
import type { BlockChange } from './blocks.js';
import { decodeArrowColumns, type ArrowColumns, type ArrowFields } from '@applied/contracts/arrow';
import { hexOf, ORDER_START, parseHex } from '@applied/contracts/brick';
import {
  parseArrowFields,
  parseFields,
  type BoardChange,
  type BrickFields,
} from '@applied/contracts/change';
import type { LeavingChange } from '../board/change-queue.js';
import type { Rect } from '../board/rect.js';
import { parseNotebook, type Notebook } from './notebook.js';
import {
  parseArrowLines,
  parseCases,
  parseSections,
  type ArrowLine,
  type PageCase,
  type VariableSection,
} from './lines.js';
import {
  listedVariables,
  readVariables,
  type ListedVariables,
  type Variable,
} from './variables.js';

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
 * Fields: cx, cy: its place (32 768 units a side); count: its bricks; rev: the last change baked
 * into it (its bytes' name)
 */
export interface ChunkPlace {
  cx: number;
  cy: number;
  count: number;
  rev: number;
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
 * LiveChange
 *
 * Usage:  a brick changed after the last bake (docs/specs/live-layer.md): its id, the number of
 * its last change, its state since (null once deleted), and an image's average colour
 * (docs/specs/images.md).
 */
interface LiveChange {
  id: number;
  seq: number;
  brick: BrickFields | null;
  imageAverage?: number;
}

/**
 * LiveArrowChange
 *
 * Usage:  an arrow changed after the last bake (docs/specs/arrows.md): its id, the number of its
 * last change, its fields since (null once deleted), its ends' bricks by id.
 */
interface LiveArrowChange {
  id: number;
  seq: number;
  arrow: ArrowFields | null;
}

/**
 * BoardDescription
 *
 * Usage:  the body of GET /v1/board (docs/specs/brick.md, docs/specs/live-layer.md,
 * docs/specs/interface-shell.md): an empty board's too, count 0, bounds 0, no chunk.
 * Fields: version (names its chunks and preview), title and titleRev (its revision), seq (the last change saved), baked (the last
 * change in the chunks), count, bounds (the bricks' extents, as of the last bake), chunks (row
 * by row, each with its revision), orders (the highest and lowest of the bricks' orders,
 * docs/specs/stacking-order.md), preview (the atlas's place and revision),
 * live (the changes after `baked`, each brick's last), arrows (the arrows' snapshot: the last
 * change it holds, its count) and liveArrows (the arrows changed after `baked`, each its last),
 * portals, pageThumbs (each whiteboard page's thumbnail, docs/specs/page-thumbs.md) and notebook
 */
export interface BoardDescription {
  /** The ETag the API gave it, sent back as it is to ask whether it changed: what it is made of is the
   * API's alone. */
  etag?: string;
  version: number;
  title: string;
  titleRev: number;
  seq: number;
  baked: number;
  count: number;
  orders: { top: number; bottom: number };
  bounds: Rect;
  chunks: ChunkPlace[];
  preview: PreviewPlace & { rev: number };
  live: LiveChange[];
  arrows: { rev: number; count: number };
  liveArrows: LiveArrowChange[];
  portals: PortalPlace[];
  pageThumbs: PageThumb[];
  // The project's sections and pages (docs/specs/notebook.md); none from an older API
  notebook?: Notebook;
  // The board's own colours, (id, 0xRRGGBBAA) (docs/specs/free-values.md); none from an older API
  colours?: [number, number][];
  // The project's variables (docs/specs/variables-and-prefabs.md); none from an older API
  variables?: Variable[];
  // The variables pages' sections (docs/specs/variables-pages.md); none from an older API
  variableSections?: VariableSection[];
  /** The arrows that carry a value and the variables pages' cases (docs/specs/formulas.md), none sent by
   * a board without any. */
  variableArrows?: ArrowLine[];
  variableCases?: PageCase[];
  /** Whether the blocks write their numbers with a comma (docs/specs/formulas-for-people.md, item 18). */
  variableComma?: boolean;
  // The prefabs' revision (docs/specs/variables-and-prefabs.md, step 3): the page reads its
  // copies' links again when it moves; none from an older API
  prefabRev?: number;
  /** The remarks' revision (docs/specs/one-simple-app.md, item 27), none sent while there are none. */
  remarkRev?: number;
}

/**
 * PageThumb
 *
 * Usage:  a whiteboard page's thumbnail, as the description lists it (docs/specs/page-thumbs.md):
 * its page's region, its revision and size. Served as an inside's thumbnail is (thumbUrl).
 */
interface PageThumb {
  region: number;
  rev: number;
  width: number;
  height: number;
}

/**
 * PortalPlace
 *
 * Usage:  a frame made into a diagram, as the description lists it (docs/specs/portals.md): its
 * inside's id, its frame's brick id and box (in the units of the level holding it), its title and
 * fill, the inside holding it (0, the board), how many objects it holds (all levels below
 * counted) and how many the page itself holds (absent from an older API), its contents' bounds in its region (null when empty), and its thumbnail's revision
 * and size (null until baked).
 */
export interface PortalPlace {
  inside: number;
  frame: number;
  x: number;
  y: number;
  width: number;
  height: number;
  title: string;
  fill: number;
  parent: number;
  count: number;
  own?: number;
  bounds: Rect | null;
  thumb: { rev: number; width: number; height: number } | null;
}

/**
 * fetchDescription
 *
 * Args:    signal: aborts the request when the page goes
 * Returns: the board's description, or null when there is no board; throws when the API is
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

  return tagged(response, parseDescription(await response.json()));
}

// A description with the ETag of the answer it came in
function tagged(response: Response, board: BoardDescription | null): BoardDescription | null {
  const etag = response.headers.get('ETag');
  return board && etag !== null ? { ...board, etag } : board;
}

/**
 * fetchDescriptionSince
 *
 * Args:    known: the description the page has; signal: aborts the request when the page goes
 * Returns: the board's description when it changed since `known` (null for no board),
 * undefined when it did not (304); throws as fetchDescription
 * Purpose: the poll of every open page (docs/specs/live-layer.md): one query on the API's side
 * and no body when nothing changed; otherwise its variables by what differs from those the page has
 */
export async function fetchDescriptionSince(
  known: BoardDescription,
  signal: AbortSignal,
): Promise<BoardDescription | null | undefined> {
  const variables = known.etag === undefined ? undefined : listedVariables();
  const response = await fetch('/v1/board', {
    signal,
    // Never kept by the browser: a page loaded later would be given what differs from this one's
    cache: 'no-store',
    headers: {
      ...(known.etag === undefined ? {} : { 'If-None-Match': known.etag }),
      ...(variables ? { 'X-Variables-Known': variables.stamp } : {}),
    },
  });

  if (response.status === 304) {
    return undefined;
  }

  if (!response.ok) {
    throw new Error(`GET /v1/board answered ${String(response.status)}`);
  }

  return tagged(response, parseDescription(await response.json(), variables));
}

/**
 * TitleRefused
 *
 * Usage:  thrown by saveTitle when the API refused the title (400: empty or too long).
 */
export class TitleRefused extends Error {
  constructor(readonly status: number) {
    super(`PUT title answered ${String(status)}`);
    this.name = 'TitleRefused';
  }
}

/**
 * saveTitle
 *
 * Args:    title: the board's new title
 * Returns: the title saved (trimmed by the API); throws a TitleRefused when the API refuses it,
 * another error when it cannot be reached
 */
export async function saveTitle(title: string): Promise<string> {
  const response = await fetch('/v1/board/title', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ title }),
  });

  if (response.status >= 400 && response.status < 500) {
    throw new TitleRefused(response.status);
  }

  if (!response.ok) {
    throw new Error(`PUT title answered ${String(response.status)}`);
  }

  const body: unknown = await response.json();

  if (!isRecord(body) || typeof body['title'] !== 'string') {
    throw new Error('PUT title answered a body of another shape.');
  }

  return body['title'];
}

/**
 * ChangesRefused
 *
 * Usage:  thrown by postChanges when the API refused the batch, `status` saying why: 400 a change
 * out of limits, 404 a brick that no longer exists, 409 a board seeded again. Nothing was saved.
 */
export class ChangesRefused extends Error {
  constructor(readonly status: number) {
    super(`POST changes answered ${String(status)}`);
    this.name = 'ChangesRefused';
  }
}

/**
 * ChangesBody
 *
 * Usage:  a batch as it is sent: `batch`, its name, by which the server writes it once however many times it comes;
 *         the changes; `parts`, the parts of a prefab's copies it creates, by reference, each with the original's brick
 *         it follows; `links`, the bricks it creates that take another's links, each with that other; `arrows`, the
 *         arrows made from one that carried a value (docs/specs/variables-and-prefabs.md, step 3).
 */
export interface ChangesBody {
  batch: string;
  changes: BoardChange[];
  parts?: Record<string, number>;
  links?: Record<string, number>;
  arrows?: Record<string, number>;
}

/**
 * LeavingBody
 *
 * Usage:  the last request of a page that goes: as any batch, `before` the one that had no answer yet, whose bricks
 *         its changes name by their references; `blocks`, the formulas not sent yet, with which it may have no change.
 */
export interface LeavingBody extends Omit<ChangesBody, 'changes'> {
  before?: ChangesBody;
  changes: LeavingChange[];
  blocks?: LeavingBlock[];
}

/**
 * LeavingBlock
 *
 * Usage:  a formula the page had not sent as it goes: a change of a block as POST /v1/blocks takes it, its brick or arrow
 *         named by its reference while the page does not know its id. Written after the changes, each on its own: one the
 *         server refuses costs nothing else.
 */
export type LeavingBlock = BlockChange & { ref?: string; kind?: 'arrow' };

/**
 * sendLeaving
 *
 * Args:    version: the board's the page changed; body: what it had not saved
 * Purpose: sent as the page goes, the browser ending the request without it (`keepalive`, 64 kB at most for all of
 *          them); nobody is left to be told of a failure
 */
export function sendLeaving(version: number, body: LeavingBody): void {
  void fetch(`/v1/board/${String(version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => undefined);
}

/**
 * postChanges
 *
 * Args:    version: the board's the page changed; body: the batch
 * Returns: the batch's last change number and the created bricks' ids by reference; throws a
 * ChangesRefused when the API refuses it, another error when it cannot be reached
 */
export async function postChanges(
  version: number,
  body: ChangesBody,
): Promise<{ seq: number; ids: Record<string, number> }> {
  const response = await fetch(`/v1/board/${String(version)}/changes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

  if (response.status >= 400 && response.status < 500) {
    throw new ChangesRefused(response.status);
  }

  if (!response.ok) {
    throw new Error(`POST changes answered ${String(response.status)}`);
  }

  const answer: unknown = await response.json();

  if (!isRecord(answer) || !isInteger(answer['seq']) || !isRecord(answer['ids'])) {
    throw new Error('POST changes answered a body of another shape.');
  }

  return answer as { seq: number; ids: Record<string, number> };
}

/**
 * reserveGroups
 *
 * Args:    count: how many group ids the page asks for, 1 to 256 (docs/specs/groups.md)
 * Returns: the first of `count` ids handed out to this page alone, the next ones following it;
 * throws when the API refuses or cannot be reached
 */
export async function reserveGroups(count: number): Promise<{ first: number; count: number }> {
  const response = await fetch('/v1/board/groups', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ count }),
  });

  if (!response.ok) {
    throw new Error(`POST groups answered ${String(response.status)}`);
  }

  const body: unknown = await response.json();

  if (!isRecord(body) || !isInteger(body['first']) || !isInteger(body['count'])) {
    throw new Error('POST groups answered a body of another shape.');
  }

  return { first: body['first'], count: body['count'] };
}

/**
 * chunkUrl, arrowsUrl, previewUrl
 *
 * Args:    version: the board's; cx, cy: the chunk; rev: its revision, the arrows' or the preview's
 * Returns: where the chunk's bricks, the arrows' snapshot or the preview atlas are read
 */
export function chunkUrl(version: number, cx: number, cy: number, rev: number): string {
  return `/v1/board/${String(version)}/chunks/${String(cx)}/${String(cy)}/${String(rev)}`;
}

function arrowsUrl(version: number, rev: number): string {
  return `/v1/board/${String(version)}/arrows/${String(rev)}`;
}

/**
 * fetchArrows
 *
 * Args:    version, rev: the board's and the arrows' snapshot's; signal: aborts the request
 * Returns: the arrows of the snapshot, as its columns; throws when the API is unreachable, answers an error or
 * bytes of another format
 */
export async function fetchArrows(
  version: number,
  rev: number,
  signal: AbortSignal,
): Promise<ArrowColumns> {
  const url = arrowsUrl(version, rev);
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  return decodeArrowColumns(new Uint8Array(await response.arrayBuffer()));
}

/**
 * previewUrl's `?v=2` sets the atlases seen through (docs/specs/page-settings.md) apart from the
 * opaque ones of before, that a browser may hold for good under the same revision. index.html's
 * bootstrap writes the same URL.
 */
export function previewUrl(version: number, rev: number): string {
  return `/v1/board/${String(version)}/preview/${String(rev)}.png?v=2`;
}

/**
 * fetchPreview
 *
 * Args:    version, rev: the board's and the preview's; signal: aborts the request when the page
 *          goes
 * Returns: the preview atlas, decoded (off the main thread); throws when the API is unreachable
 * or answers an error
 * Purpose: the first call takes the image index.html's bootstrap already fetched and decoded,
 * when it is of this revision; otherwise, or later, asks again
 */
export async function fetchPreview(
  version: number,
  rev: number,
  signal: AbortSignal,
): Promise<ImageBitmap> {
  const bootstrapped = window.boardPreview;
  window.boardPreview = undefined;
  const url = previewUrl(version, rev);
  const early = await bootstrapped?.catch(() => undefined);

  if (early?.path === url) {
    return early.image;
  }

  early?.image.close();
  const response = await fetch(url, { signal });

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  return createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' });
}

/**
 * parseDescription
 *
 * Args:    body: the JSON of GET /v1/board; known: the list of variables its request named, if any
 * Returns: the description, an empty board's too (count 0, its version given); null for
 * `{ count: 0 }` alone (no board); throws for any other shape
 */
export function parseDescription(body: unknown, known?: ListedVariables): BoardDescription | null {
  if (!isRecord(body)) {
    throw new Error('GET /v1/board answered a body of another shape.');
  }

  if (body['count'] === 0 && body['version'] === undefined) {
    return null;
  }

  const { version, title, titleRev, seq, baked, count, bounds, chunks, preview, live } = body;
  // An API older than the arrows sends none
  const arrows = body['arrows'] ?? { rev: 0, count: 0 };
  const liveArrows = body['liveArrows'] ?? [];
  // An API older than the stacking order sends none: the orders a migration starts from
  const orders = body['orders'] ?? { top: ORDER_START, bottom: ORDER_START };
  // An API older than the portals sends none (docs/specs/portals.md)
  const portals = body['portals'] ?? [];
  // An API older than the pages' thumbnails sends none (docs/specs/page-thumbs.md)
  const pageThumbs = body['pageThumbs'] ?? [];

  if (
    !isInteger(version) ||
    typeof title !== 'string' ||
    !isInteger(titleRev) ||
    !isInteger(seq) ||
    !isInteger(baked) ||
    !isInteger(count) ||
    !isRecord(bounds) ||
    !['minX', 'minY', 'maxX', 'maxY'].every((side) => Number.isFinite(bounds[side])) ||
    !Array.isArray(chunks) ||
    !chunks.every(
      (chunk) =>
        isRecord(chunk) &&
        isInteger(chunk['cx']) &&
        isInteger(chunk['cy']) &&
        isInteger(chunk['count']) &&
        isInteger(chunk['rev']),
    ) ||
    !isRecord(preview) ||
    !['cx', 'cy', 'columns', 'rows', 'rev'].every((field) => isInteger(preview[field])) ||
    !Array.isArray(live) ||
    !live.every(
      (change) =>
        isRecord(change) &&
        isInteger(change['id']) &&
        isInteger(change['seq']) &&
        (change['imageAverage'] === undefined || isInteger(change['imageAverage'])) &&
        (change['brick'] === null || isBrick(change['brick'])),
    ) ||
    !isRecord(orders) ||
    !isInteger(orders['top']) ||
    !isInteger(orders['bottom']) ||
    !isRecord(arrows) ||
    !isInteger(arrows['rev']) ||
    !isInteger(arrows['count']) ||
    !Array.isArray(liveArrows) ||
    !liveArrows.every(
      (change) =>
        isRecord(change) &&
        isInteger(change['id']) &&
        isInteger(change['seq']) &&
        (change['arrow'] === null || isArrow(change['arrow'])),
    ) ||
    !Array.isArray(portals) ||
    !portals.every(isPortal) ||
    !Array.isArray(pageThumbs) ||
    !pageThumbs.every(
      (thumb) =>
        isRecord(thumb) &&
        ['region', 'rev', 'width', 'height'].every((field) => isInteger(thumb[field])),
    )
  ) {
    throw new Error('GET /v1/board answered a body of another shape.');
  }

  // An API older than the notebook sends none: the board is then its one page
  const notebook = parseNotebook(body['notebook']);
  // An API older than the free colours sends none; a colour it cannot read is left out
  const colours = parseColours(body['colours']);
  const variables = readVariables(body, known);
  const variableSections =
    body['variableSections'] === undefined ? undefined : parseSections(body['variableSections']);
  const variableArrows =
    body['variableArrows'] === undefined ? undefined : parseArrowLines(body['variableArrows']);
  const variableCases =
    body['variableCases'] === undefined ? undefined : parseCases(body['variableCases']);

  return {
    ...body,
    orders,
    arrows,
    liveArrows,
    portals,
    pageThumbs,
    notebook,
    colours,
    variables,
    variableSections,
    variableArrows,
    variableCases,
  } as unknown as BoardDescription;
}

// The board's own colours as the description lists them: `[{ id, rgba: "#…" }]`
function parseColours(value: unknown): [number, number][] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }

  const colours: [number, number][] = [];

  for (const entry of value) {
    const rgba =
      isRecord(entry) && typeof entry['rgba'] === 'string' ? parseHex(entry['rgba']) : undefined;

    if (isRecord(entry) && isInteger(entry['id']) && rgba !== undefined) {
      colours.push([entry['id'], rgba]);
    }
  }

  return colours;
}

/**
 * registerColour
 *
 * Args:    rgba: a colour, 0xRRGGBBAA
 * Returns: the board's id for it, numbered by the server when it is new (POST /v1/board/colours)
 * Purpose: a colour is the board's before a brick is painted with it (docs/specs/free-values.md)
 */
export async function registerColour(rgba: number): Promise<number> {
  const response = await fetch('/v1/board/colours', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ rgba: hexOf(rgba) }),
  });
  const body: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    const message = isRecord(body) && typeof body['message'] === 'string' ? body['message'] : '';
    throw new Error(message || `POST /v1/board/colours answered ${String(response.status)}.`);
  }

  if (!isRecord(body) || !isInteger(body['id'])) {
    throw new Error('POST /v1/board/colours answered a body of another shape.');
  }

  return body['id'];
}

// Whether a value is a portal as the description lists it (docs/specs/portals.md)
function isPortal(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const { bounds, thumb } = value;

  return (
    ['inside', 'frame', 'fill', 'parent', 'count'].every((field) => isInteger(value[field])) &&
    ['x', 'y', 'width', 'height'].every((field) => Number.isFinite(value[field])) &&
    (value['own'] === undefined || isInteger(value['own'])) &&
    typeof value['title'] === 'string' &&
    (bounds === null ||
      (isRecord(bounds) &&
        ['minX', 'minY', 'maxX', 'maxY'].every((side) => Number.isFinite(bounds[side])))) &&
    (thumb === null ||
      (isRecord(thumb) && ['rev', 'width', 'height'].every((field) => isInteger(thumb[field]))))
  );
}

// Whether a value is a brick's every field within its limits
function isBrick(value: unknown): boolean {
  try {
    parseFields(value, 'brick', true);
    return true;
  } catch {
    return false;
  }
}

// Whether a value is an arrow's every field within its limits, its ends' bricks by id
function isArrow(value: unknown): boolean {
  try {
    const arrow = parseArrowFields(value, 'arrow', true);
    return [arrow.start.brick, arrow.end.brick].every(
      (brick) => brick === null || typeof brick === 'number',
    );
  } catch {
    return false;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isInteger(value: unknown): value is number {
  return Number.isInteger(value);
}
