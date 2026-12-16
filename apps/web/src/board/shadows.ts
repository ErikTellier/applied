// The bricks' shadows, apart from PixiJS (docs/specs/shadow-and-image-fill.md): which bricks have
// one that is drawn, and, a chunk at a time, those bricks alone gathered in a buffer of their own.
// A chunk of a thousand bricks with ten shadows draws ten more quads, and one with none draws
// nothing more: the bricks' own buffer and shader do not know of them. A gathered brick is laid
// out as a live one (LIVE_INSTANCE_BYTES: its instance, its rank, then the slot of its frame), so
// one shader draws the shadows of the chunks and those of the live layer.
import {
  MAX_SHADOW_BLUR,
  MIN_SHADOW_OFFSET,
  NO_SHADOW,
  SHAPE_ICON,
  SHAPE_STROKE,
  SHAPE_TEXT,
} from '@applied/contracts/brick';
import type { ChunkExtras } from '@applied/contracts/chunk';
import { INSTANCE_BYTES, SHADOW_OFFSET, shapeAt } from './gpu-layout.js';

/** How far a shadow is drawn past its brick's box at most, in board units: offset and blur. */
export const SHADOW_REACH = MAX_SHADOW_BLUR - MIN_SHADOW_OFFSET;

// The words of a chunk's instance, and those of a gathered one, its rank and its frame's slot last
const WORDS = INSTANCE_BYTES / 4;
const GATHERED_WORDS = WORDS + 2;

/**
 * ChunkShadows
 *
 * Usage:  the bricks of a chunk whose shadow is drawn: their indices in it, in drawing order, and
 *         their instances, gathered.
 */
export interface ChunkShadows {
  readonly index: Uint32Array;
  readonly instances: Float32Array<ArrayBuffer>;
}

/**
 * holdsShadow
 *
 * Args:    shape: a brick's
 * Returns: whether it may have a shadow (docs/specs/shadow-and-image-fill.md, item 1): any box, a
 *          note, a frame, a card, a picture and an icon; not a free text nor a stroke
 */
export function holdsShadow(shape: number): boolean {
  return shape !== SHAPE_TEXT && shape !== SHAPE_STROKE;
}

/**
 * gatherShadows
 *
 * Args:    chunk: a chunk just loaded: its instances, its orders and its bricks' extras; frames: the
 *          slots of its bricks' frames (ClipTable.chunkSlots), undefined when none is in one
 * Returns: its bricks with a shadow, undefined when none has; an icon's is left to the icons'
 *          layer, which draws its silhouette (board-icons.ts)
 */
export function gatherShadows(
  chunk: {
    readonly instances: ArrayBuffer;
    readonly order: Uint32Array;
    readonly extras?: ChunkExtras | undefined;
  },
  frames?: Float32Array,
): ChunkShadows | undefined {
  const { extras } = chunk;

  if (!extras) {
    return undefined;
  }

  const bytes = new Uint8Array(chunk.instances);
  const index = extras.index.filter((i, n) => {
    const shape = shapeAt(bytes, i);
    return extras.shadow[n] !== NO_SHADOW && holdsShadow(shape) && shape !== SHAPE_ICON;
  });

  if (index.length === 0) {
    return undefined;
  }

  const shadows = {
    index: Uint32Array.from(index),
    instances: new Float32Array(index.length * GATHERED_WORDS),
  };
  shadows.index.forEach((i, n) => {
    shadows.instances[n * GATHERED_WORDS + WORDS] = chunk.order[i] ?? 0;
    shadows.instances[n * GATHERED_WORDS + WORDS + 1] = frames?.[i] ?? 0;
  });
  refreshShadows(shadows, chunk.instances);

  return shadows;
}

/**
 * refreshShadows
 *
 * Args:    shadows: a chunk's bricks with a shadow; instances: the chunk's, as they are now
 * Purpose: their instances copied again after the live layer hid or showed some of the chunk's
 *          bricks: a hidden brick has no size, and no shadow
 */
export function refreshShadows(shadows: ChunkShadows, instances: ArrayBuffer): void {
  // As words: a colour's bytes may read as NaN as a float, whose bits a copy may change
  const from = new Uint32Array(instances);
  const to = new Uint32Array(shadows.instances.buffer);

  shadows.index.forEach((i, n) => {
    for (let word = 0; word < WORDS; word++) {
      to[n * GATHERED_WORDS + word] = from[i * WORDS + word] ?? 0;
    }
  });
}

/**
 * anyShadow
 *
 * Args:    instances: live bricks, each its instance, rank and frame; count: how many are drawn
 * Returns: whether one of them has a shadow, whatever its shape
 * Purpose: the live shadows' draw left out while none of the live bricks has one
 */
export function anyShadow(instances: Float32Array<ArrayBuffer>, count: number): boolean {
  const words = new Uint32Array(instances.buffer);

  for (let i = 0; i < count; i++) {
    if (words[i * GATHERED_WORDS + SHADOW_OFFSET / 4] !== NO_SHADOW) {
      return true;
    }
  }

  return false;
}
