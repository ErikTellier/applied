// The styles the board is drawn with (docs/specs/inspector-looks.md, Drawing), apart from PixiJS so it
// is unit tested without a GPU: which bricks leave the bricks' mesh for what their style asks, the
// table the shaders read those styles from, and, a chunk at a time, those bricks gathered in a
// buffer of their own. A distinct style takes one place in the table, whatever the number of bricks
// that have it, counted so that it is given back with the last of them: a hundred buttons alike
// hold one, and changing one of them writes its own instance alone.
import { NO_IMAGE_INDEX, type ChunkParents } from '@applied/contracts/chunk';
import {
  ALL_SIDES,
  CROP_PLACES,
  MAX_FILLS,
  MAX_STOPS,
  parseStyle,
  type Fill,
  type StyleMore,
} from '@applied/contracts/style-more';
import type { ChunkImages } from './chunk-load.js';
import { INSTANCE_BYTES, lookAt, shapeAt } from './gpu-layout.js';
import { softened } from './effect-kinds.js';
import { drawnStyled } from './styled-bricks.js';

/** The texels of a style: its corners, its marks and its crop, then each fill with its stops. */
export const STYLE_HEAD = 3;
export const FILL_TEXELS = 1 + MAX_STOPS;
export const STYLE_TEXELS = 32;

/** The styles in a row of the table's texture, and the most it holds: past them, a brick is drawn
 * as if it had none. */
export const STYLES_A_ROW = 32;
export const MAX_STYLES = STYLES_A_ROW * 2_048;

/** The kinds of a fill, as the shader reads them. */
export const FILL_COLOUR = 0;
export const FILL_LINEAR = 1;
export const FILL_RADIAL = 2;
export const FILL_PICTURE = 3;

const STYLE_FLOATS = STYLE_TEXELS * 4;

/**
 * StyleTable
 *
 * Usage:  take() a style's place for each brick drawn with it, give() it back once it is not; read
 *         `data` from `dirtyFrom` to `dirtyTo`, then clean(). Place 0 is no style at all.
 */
export class StyleTable {
  /** The styles, STYLE_TEXELS texels each, STYLES_A_ROW a row of the texture. */
  data = new Float32Array(STYLES_A_ROW * STYLE_FLOATS);
  /** The places written since clean(): from `dirtyFrom` to `dirtyTo`, excluded. */
  dirtyFrom = 0;
  dirtyTo = 1;

  private readonly places = new Map<string, number>();
  private readonly texts: (string | undefined)[] = [''];
  private readonly counts: number[] = [1];
  private readonly free: number[] = [];

  constructor() {
    this.write(0, parseStyle(''));
  }

  /** The distinct styles held. */
  get size(): number {
    return this.places.size;
  }

  /**
   * take
   *
   * Args:    text: a brick's `styleMore`
   * Returns: its style's place, counted once more; 0 for none, or when the table is full
   */
  take(text: string | undefined): number {
    if (text === undefined || text === '') {
      return 0;
    }

    let place = this.places.get(text);

    if (place === undefined) {
      if (this.free.length === 0 && this.texts.length >= MAX_STYLES) {
        return 0;
      }

      place = this.free.pop() ?? this.texts.length;
      this.places.set(text, place);
      this.texts[place] = text;
      this.counts[place] = 0;
      this.write(place, parseStyle(text));
    }

    this.counts[place] = (this.counts[place] ?? 0) + 1;

    return place;
  }

  /**
   * give
   *
   * Args:    place: one taken
   * Purpose: counted once less, and free for another style with the last brick that had it
   */
  give(place: number): void {
    if (place === 0) {
      return;
    }

    const left = (this.counts[place] ?? 0) - 1;
    this.counts[place] = left;

    if (left === 0) {
      this.places.delete(this.texts[place] ?? '');
      this.texts[place] = undefined;
      this.free.push(place);
    }
  }

  /**
   * clean
   *
   * Purpose: what was written is on the GPU
   */
  clean(): void {
    this.dirtyFrom = Infinity;
    this.dirtyTo = 0;
  }

  // A style written at its place, the table doubled first when it is past its end
  private write(place: number, style: StyleMore): void {
    const at = place * STYLE_FLOATS;

    if (at >= this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }

    const { data } = this;
    data.fill(0, at, at + STYLE_FLOATS);
    data.set(style.corners ?? [-1, -1, -1, -1], at);
    // A hidden fill is not written at all; the picture among the fills, hidden or not, is no longer
    // drawn with the first one
    const shown = (style.fills ?? []).filter((fill) => fill.hidden !== true).slice(0, MAX_FILLS);
    const placed = style.fills?.some((fill) => fill.kind === 'picture') === true;
    data.set([style.sides ?? ALL_SIDES, style.flip ?? 0, shown.length, placed ? 1 : 0], at + 4);
    const { crop } = style;

    if (crop) {
      data.set([crop.x / CROP_PLACES, crop.y / CROP_PLACES, crop.zoom / 100, 1], at + 8);
    }

    shown.forEach((fill, i) => {
      writeFill(data, at + (STYLE_HEAD + i * FILL_TEXELS) * 4, fill);
    });
    this.dirtyFrom = Math.min(this.dirtyFrom, place);
    this.dirtyTo = Math.max(this.dirtyTo, place + 1);
  }
}

// A fill as the shader reads it: its kind, then its opacity and paint, or its angle and stops'
// count; each stop's place, paint and opacity after it
function writeFill(data: Float32Array, at: number, fill: Fill): void {
  switch (fill.kind) {
    case 'colour':
      data.set([FILL_COLOUR, fill.opacity / 100, fill.color], at);
      return;
    case 'picture':
      data.set([FILL_PICTURE, fill.opacity / 100], at);
      return;
    case 'linear':
    case 'radial':
      data.set(
        fill.kind === 'linear'
          ? [FILL_LINEAR, (fill.angle * Math.PI) / 180, fill.stops.length]
          : [FILL_RADIAL, 0, fill.stops.length],
        at,
      );
      fill.stops.forEach((stop, i) => {
        data.set([stop.place / 100, stop.color, stop.opacity / 100], at + (i + 1) * 4);
      });
  }
}

/**
 * stylesOf
 *
 * Args:    parents: a chunk's bricks with settings
 * Returns: the settings of those with a style, by their index; undefined when none has one
 */
export function stylesOf(
  parents: ChunkParents | undefined,
): ReadonlyMap<number, StyleMore> | undefined {
  if (!parents?.style.some((text) => text !== '')) {
    return undefined;
  }

  const styles = new Map<number, StyleMore>();
  parents.style.forEach((text, n) => {
    if (text !== '') {
      styles.set(parents.index[n] ?? 0, parseStyle(text));
    }
  });

  return styles;
}

/** The words of a brick drawn by the styled layer: a live brick's (its instance, its rank, the slot of
 * its frame), then its style's place. */
export const STYLED_WORDS = INSTANCE_BYTES / 4 + 3;
const WORDS = INSTANCE_BYTES / 4;

/**
 * ChunkStyled
 *
 * Usage:  the bricks of a chunk drawn with their style: every place they took by their index, and
 *         the instances of those the styled layer draws, gathered in drawing order. Those filled
 *         with a picture are not among these, the pictures' layer draws them, nor those a layer
 *         blur softens, which the effects' layer draws.
 */
export interface ChunkStyled {
  readonly places: ReadonlyMap<number, number>;
  readonly index: Uint32Array;
  readonly instances: Float32Array<ArrayBuffer>;
}

/**
 * gatherStyled
 *
 * Args:    chunk: a chunk just loaded; frames: the slots of its bricks' frames
 *          (ClipTable.chunkSlots); table: where their styles are written
 * Returns: its bricks drawn with their style, undefined when none is
 */
export function gatherStyled(
  chunk: {
    readonly instances: ArrayBuffer;
    readonly order: Uint32Array;
    readonly parents?: ChunkParents | undefined;
    readonly images?: Pick<ChunkImages, 'index'> | undefined;
  },
  frames: Float32Array | undefined,
  table: StyleTable,
): ChunkStyled | undefined {
  const { parents } = chunk;

  if (!parents?.style.some((text) => text !== '')) {
    return undefined;
  }

  const bytes = new Uint8Array(chunk.instances);
  const shorts = new Uint16Array(chunk.instances);
  const places = new Map<number, number>();
  // Drawn softened by the effects' layer, with the same style (board-effects.ts)
  const soft = new Set<number>();

  parents.style.forEach((text, n) => {
    const i = parents.index[n] ?? 0;

    if (softened(shapeAt(bytes, i), pictured(chunk.images, i), text) > 0) {
      soft.add(i);
    }

    if (text !== '' && drawnStyled(shapeAt(bytes, i), lookAt(shorts, i), parseStyle(text))) {
      places.set(i, table.take(text));
    } else if (text !== '' && pictured(chunk.images, i)) {
      // Its crop, or its picture hidden among its fills: told by the pictures' layer alone
      places.set(i, table.take(text));
    }
  });

  if (places.size === 0) {
    return undefined;
  }

  const index = Uint32Array.from(
    [...places.keys()].filter((i) => !pictured(chunk.images, i) && !soft.has(i)),
  ).sort();
  const instances = new Float32Array(index.length * STYLED_WORDS);
  index.forEach((i, n) => {
    instances[n * STYLED_WORDS + WORDS] = chunk.order[i] ?? 0;
    instances[n * STYLED_WORDS + WORDS + 1] = frames?.[i] ?? 0;
    instances[n * STYLED_WORDS + WORDS + 2] = places.get(i) ?? 0;
  });
  const gathered = { places, index, instances };
  refreshStyled(gathered, chunk.instances);

  return gathered;
}

const pictured = (images: Pick<ChunkImages, 'index'> | undefined, i: number): boolean =>
  images !== undefined && (images.index[i] ?? NO_IMAGE_INDEX) !== NO_IMAGE_INDEX;

/**
 * refreshStyled
 *
 * Args:    styled: a chunk's bricks drawn with their style; instances: the chunk's, as they are now
 * Purpose: their instances copied again after the live layer hid or showed some of the chunk's
 *          bricks: a hidden one has no size
 */
export function refreshStyled(styled: ChunkStyled, instances: ArrayBuffer): void {
  // As words: a colour's bytes may read as NaN as a float, whose bits a copy may change
  const from = new Uint32Array(instances);
  const to = new Uint32Array(styled.instances.buffer);

  styled.index.forEach((i, n) => {
    for (let word = 0; word < WORDS; word++) {
      to[n * STYLED_WORDS + word] = from[i * WORDS + word] ?? 0;
    }
  });
}
