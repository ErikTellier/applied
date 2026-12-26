// Loading a chunk, off the main thread (docs/specs/engine-optimisation.md, Front): the worker
// (chunk.worker.ts) fetches it, the browser ungzips it, it is decoded and turned into the GPU
// layout there, its ids and texts' bytes copied apart, and all handed back without a copy: the texts are
// decoded on the main thread one at a time, when their cell is built, never a chunk's worth at
// once. ChunkLoader is the main thread's side. A chunk the API sends but this front cannot read (a
// format it does not know) rejects as UnreadableChunk, which asking again would not cure. A chunk's
// strokes (docs/specs/pencil.md) are built into their strips there too, and their points kept,
// for the hit test and the live layer. Its bricks' groups (docs/specs/groups.md) are kept as
// the chunk holds them, offsets and ids, for a click to find a group's members. Its images
// (docs/specs/images.md) are listed apart, with their hashes and average colours, for the
// pictures' layer to draw them. Its icons (docs/specs/icon-library.md) are listed apart too, with
// their names, which are taken out of its texts: an icon's name is never drawn as a text. Its
// frames' insides (docs/specs/insides.md) are copied apart, for the page to find each compact
// frame and its region, and so are their layouts (docs/specs/container-layout.md), for the edits
// to place a frame's children. Its bricks' extras (docs/specs/figma-like-pocs.md: a font, a line
// height, a sizing, an image fit, a shadow or a dotted border) are copied apart too, for the page
// to keep them when it edits a baked brick; and so are the text colours of the bricks whose border
// has its own (docs/specs/stroke-colour.md), as the instances hold the line's. Its large bricks
// (docs/specs/layouts-without-limits.md) are listed with how far they reach, to look for them, and
// the frames holding its bricks are copied apart, for the page to find what a frame holds.
import { SHAPE_ICON } from '@applied/contracts/brick';
import type { BrickFields } from '@applied/contracts/change';
import {
  type Chunk,
  type ChunkExtras,
  type ChunkParents,
  chunkImageHash,
  decodeChunk,
  DOTTED_FIT_BIT,
  letteringShape,
  NO_IMAGE_INDEX,
  paintParts,
} from '@applied/contracts/chunk';
import { apiAddress } from '../api/versions.js';
import { probe, type WorkerTimes } from '../session/probe.js';
import { lineColorAt, toGpuLayout } from './gpu-layout.js';
import { largeBricks, type LargeBricks } from './large-bricks.js';
import { chunkStrokes, type ChunkStrokes } from './stroke-shape.js';

/**
 * loadChunk
 *
 * Args:    url: the chunk's; load: fetch, or a fake in the tests
 * Returns: the chunk's instances in the GPU layout, its ids and its texts; throws when the API answers an
 * error or a body that is not a chunk
 */
export async function loadChunk(url: string, load: typeof fetch = fetch): Promise<LoadedChunk> {
  const response = await load(url);

  if (!response.ok) {
    throw new Error(`GET ${url} answered ${String(response.status)}`);
  }

  const chunk = decodeChunk(await response.arrayBuffer());
  const instances = toGpuLayout(chunk);
  const points = { offsets: chunk.pointOffsets.slice(), bytes: chunk.pointBytes.slice() };
  // Copied apart from the chunk's bytes, which are not kept (views on them from version 10)
  const ids = chunk.id.slice();
  const order = chunk.order.slice();
  const icons = chunkIcons(chunk);

  return {
    instances,
    ids,
    texts: icons ? textsWithout(chunk, icons.bricks) : textsOf(chunk),
    points,
    strokes: chunkStrokes(instances, points.offsets, points.bytes, order),
    order,
    byId: indicesById(ids),
    groups: { offsets: chunk.groupOffsets.slice(), ids: chunk.groupIds.slice() },
    images: chunkImages(chunk),
    icons,
    insides:
      chunk.insides.id.length === 0
        ? undefined
        : {
            index: chunk.insides.index.slice(),
            id: chunk.insides.id.slice(),
            scale: chunk.insides.scale.slice(),
          },
    layouts:
      chunk.layouts.index.length === 0
        ? undefined
        : { index: chunk.layouts.index.slice(), layout: chunk.layouts.layout.slice() },
    extras:
      chunk.extras.index.length === 0
        ? undefined
        : {
            index: chunk.extras.index.slice(),
            font: chunk.extras.font.slice(),
            lineHeight: chunk.extras.lineHeight.slice(),
            sizing: chunk.extras.sizing.slice(),
            fit: chunk.extras.fit.slice(),
            shadow: chunk.extras.shadow.slice(),
          },
    textColors: chunkTextColors(chunk),
    large: largeBricks(chunk, instances),
    parents:
      chunk.parents.index.length === 0
        ? undefined
        : {
            index: chunk.parents.index.slice(),
            id: chunk.parents.id.slice(),
            placing: chunk.parents.placing.slice(),
            more: chunk.parents.more,
            name: chunk.parents.name,
            style: chunk.parents.style,
            definition: chunk.parents.definition,
          },
  };
}

/**
 * ChunkTextColors
 *
 * Usage:  the text colours of a chunk's bricks whose border has a colour of its own
 *         (docs/specs/stroke-colour.md), whose instances hold the line's: brick `index[n]`'s text
 *         is in `color[n]`; in the chunk's order of bricks.
 */
export interface ChunkTextColors {
  index: Uint32Array<ArrayBuffer>;
  color: Uint8Array<ArrayBuffer>;
}

/**
 * chunkTextColors
 *
 * Args:    chunk: a decoded chunk
 * Returns: the text colours its instances do not hold, copied apart from its bytes; undefined for
 *          a chunk whose borders all follow their bricks' colour
 */
function chunkTextColors(chunk: Chunk): ChunkTextColors | undefined {
  const { index } = chunk.strokeColors;

  if (index.length === 0) {
    return undefined;
  }

  // The theme's colour is in the brick's paint, a board's own in the paints, listed in the same
  // order: both lists read once, side by side
  const { index: painted, pair } = chunk.paints;
  let next = 0;

  return {
    index: index.slice(),
    color: Uint8Array.from(index, (i) => {
      while ((painted[next] ?? Infinity) < i) {
        next += 1;
      }

      return painted[next] === i ? (pair[next * 2 + 1] ?? 0) : paintParts(chunk.fill[i] ?? 0).color;
    }),
  };
}

/**
 * textColorAt
 *
 * Args:    bytes: a chunk's instances, as bytes; i: a brick's index in it; own: the chunk's text
 *          colours its instances do not hold
 * Returns: the colour the brick's text is drawn in
 */
export function textColorAt(
  bytes: Uint8Array,
  i: number,
  own: ChunkTextColors | undefined,
): number {
  const at = extraIndexAt(own, i);

  return at < 0 ? lineColorAt(bytes, i) : (own?.color[at] ?? 0);
}

// A chunk's texts, copied apart from its bytes
function textsOf(chunk: Chunk): TextBlock {
  return { offsets: chunk.textOffsets.slice(), bytes: chunk.textBytes.slice() };
}

// A chunk's texts, the icons' names left out (their texts empty)
function textsWithout(chunk: Chunk, icons: Uint32Array): TextBlock {
  const offsets = new Uint32Array(chunk.count + 1);
  const bytes = new Uint8Array(chunk.textBytes.length);
  let length = 0;
  let next = 0;

  for (let i = 0; i < chunk.count; i++) {
    offsets[i] = length;

    if (icons[next] === i) {
      next += 1;
      continue;
    }

    const text = chunk.textBytes.subarray(chunk.textOffsets[i], chunk.textOffsets[i + 1]);
    bytes.set(text, length);
    length += text.length;
  }

  offsets[chunk.count] = length;

  return { offsets, bytes: bytes.slice(0, length) };
}

/**
 * ChunkIcons
 *
 * Usage:  a chunk's icons (docs/specs/icon-library.md): the bricks that are icons (their indices,
 * in drawing order) and their names, in the same order.
 */
export interface ChunkIcons {
  bricks: Uint32Array<ArrayBuffer>;
  names: string[];
}

/**
 * chunkIcons
 *
 * Args:    chunk: a decoded chunk
 * Returns: its icons, their names decoded; undefined for a chunk that holds none
 */
function chunkIcons(chunk: Chunk): ChunkIcons | undefined {
  const bricks: number[] = [];
  const names: string[] = [];

  for (let i = 0; i < chunk.count; i++) {
    if (letteringShape(chunk.lettering[i] ?? 0, chunk.style[i] ?? 0) === SHAPE_ICON) {
      bricks.push(i);
      names.push(
        decoder.decode(chunk.textBytes.subarray(chunk.textOffsets[i], chunk.textOffsets[i + 1])),
      );
    }
  }

  return bricks.length === 0 ? undefined : { bricks: Uint32Array.from(bricks), names };
}

/**
 * iconNameAt
 *
 * Args:    icons: a chunk's; i: a brick's index in it
 * Returns: the icon's name, '' for a brick that is not an icon
 */
export function iconNameAt(icons: ChunkIcons | undefined, i: number): string {
  if (!icons) {
    return '';
  }

  // Binary search: the bricks are in drawing order
  let low = 0;
  let high = icons.bricks.length - 1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    const at = icons.bricks[middle] ?? 0;

    if (at === i) {
      return icons.names[middle] ?? '';
    }

    if (at < i) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return '';
}

/**
 * ChunkImages
 *
 * Usage:  a chunk's images (docs/specs/images.md): the bricks that are images (their indices, in
 * drawing order), each brick's index into the chunk's pictures (NO_IMAGE_INDEX for none), and the
 * pictures' hashes and average colours (0xRRGGBB).
 */
export interface ChunkImages {
  bricks: Uint32Array<ArrayBuffer>;
  index: Uint16Array<ArrayBuffer>;
  hashes: string[];
  averages: Uint32Array<ArrayBuffer>;
}

/**
 * chunkImages
 *
 * Args:    chunk: a decoded chunk
 * Returns: its images, copied apart from its bytes; undefined for a chunk that holds none
 */
function chunkImages(chunk: Chunk): ChunkImages | undefined {
  const pictures = chunk.imageAverages.length;

  if (pictures === 0) {
    return undefined;
  }

  const bricks: number[] = [];

  for (let i = 0; i < chunk.count; i++) {
    if (chunk.imageIndex[i] !== NO_IMAGE_INDEX) {
      bricks.push(i);
    }
  }

  return {
    bricks: Uint32Array.from(bricks),
    index: chunk.imageIndex.slice(),
    hashes: Array.from({ length: pictures }, (_, k) => chunkImageHash(chunk, k)),
    averages: chunk.imageAverages.slice(),
  };
}

/**
 * indicesById
 *
 * Args:    ids: a chunk's bricks' ids, in drawing order
 * Returns: the bricks' indices by increasing id, for indexOf's binary search
 * Purpose: built once a chunk is loaded, in its worker; the drawing order no longer follows the
 * ids (docs/specs/stacking-order.md)
 */
function indicesById(ids: Uint32Array): Uint32Array<ArrayBuffer> {
  const indices = new Uint32Array(ids.length);

  for (let i = 0; i < ids.length; i++) {
    indices[i] = i;
  }

  return indices.sort((a, b) => (ids[a] ?? 0) - (ids[b] ?? 0));
}

/**
 * TextBlock
 *
 * Usage:  a chunk's texts as encoded: brick i's text is `bytes` from `offsets[i]` to
 * `offsets[i + 1]`, UTF-8; each in its own buffer, to transfer.
 */
export interface TextBlock {
  offsets: Uint32Array<ArrayBuffer>;
  bytes: Uint8Array<ArrayBuffer>;
}

/**
 * LoadedChunk
 *
 * Usage:  a chunk ready to draw: its instances in the GPU layout, and its bricks' ids, texts,
 * strokes' points (as TextBlock holds texts) and orders in the same order, the drawing order (by
 * order, then id; docs/specs/stacking-order.md), the bricks' indices by increasing id, and its
 * strokes' strips, if it holds any.
 */
export interface LoadedChunk {
  instances: ArrayBuffer;
  ids: Uint32Array<ArrayBuffer>;
  texts: TextBlock;
  points: TextBlock;
  strokes: ChunkStrokes | undefined;
  order: Uint32Array<ArrayBuffer>;
  byId: Uint32Array<ArrayBuffer>;
  groups: GroupBlock;
  images: ChunkImages | undefined;
  icons: ChunkIcons | undefined;
  insides: ChunkInsides | undefined;
  layouts: ChunkLayouts | undefined;
  extras: ChunkExtras | undefined;
  textColors: ChunkTextColors | undefined;
  large: LargeBricks | undefined;
  parents: ChunkParents | undefined;
}

/**
 * extraIndexAt
 *
 * Args:    extras: a chunk's, or its text colours; i: a brick's index in it
 * Returns: where they list the brick, -1 when they do not
 * Purpose: a text's font, line height and colour read as it is drawn (docs/specs/typography.md): a page of
 *          texts in other families lists them all, so the list, in the chunk's order, is searched by
 *          halves
 */
export function extraIndexAt(extras: Pick<ChunkExtras, 'index'> | undefined, i: number): number {
  if (!extras) {
    return -1;
  }

  const { index } = extras;
  let low = 0;
  let high = index.length - 1;

  while (low <= high) {
    const middle = (low + high) >>> 1;
    const at = index[middle] ?? 0;

    if (at === i) {
      return middle;
    }

    if (at < i) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return -1;
}

/**
 * extraFieldsAt
 *
 * Args:    extras: a chunk's; i: a brick's index in it
 * Returns: the brick's POCs' values (docs/specs/figma-like-pocs.md), each only when it is not 0,
 *          as the server sends a live brick's; nothing for a brick the extras do not list
 * Purpose: few bricks have one, so the short list is read whole
 */
export function extraFieldsAt(
  extras: ChunkExtras | undefined,
  i: number,
): Pick<BrickFields, 'font' | 'lineHeight' | 'shadow' | 'sizing' | 'imageFit' | 'dotted'> {
  if (extras) {
    for (let k = 0; k < extras.index.length; k += 1) {
      if (extras.index[k] === i) {
        const font = extras.font[k] ?? 0;
        const lineHeight = extras.lineHeight[k] ?? 0;
        const shadow = extras.shadow[k] ?? 0;
        const sizing = extras.sizing[k] ?? 0;
        const fit = extras.fit[k] ?? 0;
        const imageFit = fit & 1;

        return {
          ...(font === 0 ? {} : { font }),
          ...(lineHeight === 0 ? {} : { lineHeight }),
          ...(shadow === 0 ? {} : { shadow }),
          ...(sizing === 0 ? {} : { sizing }),
          ...(imageFit === 0 ? {} : { imageFit }),
          ...((fit >>> DOTTED_FIT_BIT) & 1 ? { dotted: true } : {}),
        };
      }
    }
  }

  return {};
}

/**
 * ChunkLayouts
 *
 * Usage:  a chunk's frames that have a layout (docs/specs/container-layout.md): brick `index[i]`'s
 *         layout is `layout[i]`, packed (board.layout.ts); in the chunk's order of bricks.
 */
export interface ChunkLayouts {
  index: Uint32Array<ArrayBuffer>;
  layout: Uint32Array<ArrayBuffer>;
}

/**
 * layoutAtIndex
 *
 * Args:    layouts: a chunk's; i: a brick's index in it
 * Returns: the brick's layout, packed; NO_LAYOUT (0) for a brick with none
 */
export function layoutAtIndex(layouts: ChunkLayouts | undefined, i: number): number {
  if (layouts) {
    for (let k = 0; k < layouts.index.length; k += 1) {
      if (layouts.index[k] === i) {
        return layouts.layout[k] ?? 0;
      }
    }
  }

  return 0;
}

/**
 * parentAtIndex
 *
 * Args:    parents: a chunk's, by increasing index; i: a brick's index in it
 * Returns: its place in those lists, -1 for a brick they leave out, which is in no frame and clips
 *          nothing (docs/specs/layouts-without-limits.md, steps 2 and 3; a frame that clips and is
 *          in none is listed with a parent of 0): a binary search, as a chunk may hold nothing but
 *          children
 */
export function parentAtIndex(parents: ChunkParents | undefined, i: number): number {
  let low = 0;
  let high = (parents?.index.length ?? 0) - 1;

  while (low <= high) {
    const middle = (low + high) >>> 1;
    const index = parents?.index[middle] ?? 0;

    if (index === i) {
      return middle;
    }

    if (index < i) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return -1;
}

/**
 * ChunkInsides
 *
 * Usage:  a chunk's frames that have an inside (docs/specs/insides.md): brick `index[i]`'s inside
 *         is `id[i]`, `scale[i]` units outside one of it; in the chunk's order of bricks.
 */
export interface ChunkInsides {
  index: Uint32Array<ArrayBuffer>;
  id: Uint32Array<ArrayBuffer>;
  scale: Float32Array<ArrayBuffer>;
}

/**
 * insideAtIndex
 *
 * Args:    insides: a chunk's; i: a brick's index in it
 * Returns: the brick's inside and its scale; { inside: 0, scale: 1 } for a brick with none
 */
export function insideAtIndex(
  insides: ChunkInsides | undefined,
  i: number,
): { inside: number; scale: number } {
  if (insides) {
    for (let k = 0; k < insides.index.length; k += 1) {
      if (insides.index[k] === i) {
        return { inside: insides.id[k] ?? 0, scale: insides.scale[k] ?? 1 };
      }
    }
  }

  return { inside: 0, scale: 1 };
}

/**
 * GroupBlock
 *
 * Usage:  a chunk's bricks' groups (docs/specs/groups.md): brick i's are `ids` from
 * `offsets[i]` to `offsets[i + 1]`, from the outermost to the innermost.
 */
export interface GroupBlock {
  offsets: Uint32Array<ArrayBuffer>;
  ids: Uint32Array<ArrayBuffer>;
}

/**
 * groupsAt
 *
 * Args:    groups: a chunk's; i: a brick's index in it
 * Returns: the brick's groups, from the outermost (none: an empty list)
 */
export function groupsAt(groups: GroupBlock, i: number): number[] {
  const start = groups.offsets[i] ?? 0;
  const end = groups.offsets[i + 1] ?? 0;
  return end > start ? Array.from(groups.ids.subarray(start, end)) : [];
}

/**
 * UnreadableChunk
 *
 * Usage:  the error a load rejects with when the API answered a body this front cannot decode,
 *         such as a chunk of a format it does not know: asked again, it would fail again.
 */
export class UnreadableChunk extends Error {
  override readonly name = 'UnreadableChunk';
}

// A text's own first character may be U+FEFF, which a decoder drops unless told
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/**
 * hasText, textAt
 *
 * Args:    texts: a chunk's; i: a brick's index in it
 * Returns: whether the brick has a text; its text, decoded ('' for none)
 */
export function hasText(texts: TextBlock, i: number): boolean {
  return (texts.offsets[i + 1] ?? 0) > (texts.offsets[i] ?? 0);
}

export function textAt(texts: TextBlock, i: number): string {
  return decoder.decode(texts.bytes.subarray(texts.offsets[i], texts.offsets[i + 1]));
}

/**
 * transfers
 *
 * Args:    chunk: loaded
 * Returns: its buffers, to hand to the main thread without a copy
 */
export function transfers(chunk: LoadedChunk): ArrayBuffer[] {
  const strokes = chunk.strokes
    ? [chunk.strokes.pen, chunk.strokes.highlighter, chunk.strokes.ranges.buffer]
    : [];
  const images = chunk.images
    ? [chunk.images.bricks.buffer, chunk.images.index.buffer, chunk.images.averages.buffer]
    : [];

  const icons = chunk.icons ? [chunk.icons.bricks.buffer] : [];
  const textColors = chunk.textColors
    ? [chunk.textColors.index.buffer, chunk.textColors.color.buffer]
    : [];

  return [
    chunk.instances,
    chunk.ids.buffer,
    chunk.texts.offsets.buffer,
    chunk.texts.bytes.buffer,
    chunk.points.offsets.buffer,
    chunk.points.bytes.buffer,
    chunk.order.buffer,
    chunk.byId.buffer,
    chunk.groups.offsets.buffer,
    chunk.groups.ids.buffer,
    ...strokes,
    ...images,
    ...icons,
    ...textColors,
    ...(chunk.large ? [chunk.large.index.buffer] : []),
    ...(chunk.parents
      ? [chunk.parents.index.buffer, chunk.parents.id.buffer, chunk.parents.placing.buffer]
      : []),
  ];
}

/**
 * ChunkRequest, ChunkAnswer
 *
 * Usage:  the messages between ChunkLoader and the worker: a request names its id and URL; the
 * answer carries the same id and either the chunk (its instances transferred) or the error's
 * message, and whether the body could not be decoded (the decoders throw a RangeError).
 */
export interface ChunkRequest {
  id: number;
  url: string;
  /** The `traceparent` to ask with, while a session is recorded. */
  trace?: string | undefined;
}

export type ChunkAnswer = { id: number; times?: WorkerTimes | undefined } & (
  { chunk: LoadedChunk } | { error: string; unreadable: boolean }
);

/**
 * WorkerPort
 *
 * Usage:  what ChunkLoader needs of a worker, so the tests give it a fake.
 */
export interface WorkerPort {
  postMessage(request: ChunkRequest): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ChunkAnswer>) => void): void;
  terminate(): void;
}

// What a chunk decoded waits for before it is given
type Ready = (chunk: LoadedChunk) => LoadedChunk | Promise<LoadedChunk>;

/** The workers decoding chunks side by side: four, as a game streams its world on a few cores. */
const CHUNK_WORKERS = 4;

/**
 * ChunkLoader
 *
 * Usage:  `load(url)` asks the least busy worker for a chunk and resolves with it, or rejects with
 * UnreadableChunk for a body it cannot decode, an Error otherwise; `destroy()` stops the workers,
 * and the loads still pending reject. `ready` gives a chunk once what draws it is there (plot-code.ts).
 */
export class ChunkLoader {
  private readonly pending = new Map<
    number,
    {
      worker: number;
      resolve: (chunk: LoadedChunk | Promise<LoadedChunk>) => void;
      reject: (error: Error) => void;
      timed: ((times?: WorkerTimes) => void) | undefined;
    }
  >();
  // The loads each worker has under way
  private readonly busy: number[];
  private nextId = 0;

  constructor(
    private readonly workers: readonly WorkerPort[],
    private readonly ready: Ready = (chunk) => chunk,
  ) {
    this.busy = workers.map(() => 0);

    for (const worker of workers) {
      worker.addEventListener('message', ({ data }) => {
        const request = this.pending.get(data.id);
        this.pending.delete(data.id);

        if (!request) {
          return;
        }

        this.busy[request.worker] = (this.busy[request.worker] ?? 1) - 1;
        request.timed?.(data.times);

        if ('chunk' in data) {
          request.resolve(this.ready(data.chunk));
        } else {
          request.reject(data.unreadable ? new UnreadableChunk(data.error) : new Error(data.error));
        }
      });
    }
  }

  load(url: string): Promise<LoadedChunk> {
    const id = this.nextId;
    this.nextId += 1;
    const index = this.busy.indexOf(Math.min(...this.busy));
    this.busy[index] = (this.busy[index] ?? 0) + 1;

    const asked = probe.asked?.();

    return new Promise((resolve, reject) => {
      this.pending.set(id, { worker: index, resolve, reject, timed: asked?.done });
      // A version's page reads the version's chunks: the workers' fetch is not the page's
      this.workers[index]?.postMessage({ id, url: apiAddress(url), trace: asked?.trace });
    });
  }

  destroy(): void {
    for (const worker of this.workers) {
      worker.terminate();
    }

    for (const { reject } of this.pending.values()) {
      reject(new Error('The chunk loader was destroyed.'));
    }

    this.pending.clear();
  }
}

/**
 * createChunkLoader
 *
 * Args:    ready: as ChunkLoader's
 * Returns: a loader over CHUNK_WORKERS new workers, built by Vite from chunk.worker.ts
 */
export function createChunkLoader(ready?: Ready): ChunkLoader {
  return new ChunkLoader(
    Array.from(
      { length: CHUNK_WORKERS },
      () => new Worker(new URL('./chunk.worker.ts', import.meta.url), { type: 'module' }),
    ),
    ready,
  );
}
