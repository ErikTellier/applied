// The large bricks of a chunk (docs/specs/layouts-without-limits.md): those with a side past
// MAX_USUAL_SIDE. What is drawn, met or routed around is looked for near where the bricks start,
// as far as a usual brick reaches; were that the largest brick's reach, every board would pay for
// it. So each chunk lists its large bricks and how far they reach together, read when it is loaded,
// and the places that look for bricks ask the few chunks that have some besides. A chunk with none
// is looked at as before.
import type { Chunk } from '@applied/contracts/chunk';
import { angleAt, INSTANCE_BYTES } from './gpu-layout.js';
import { intersects, type Rect } from './rect.js';
import { turnedBox } from './rotation.js';
import { SHADOW_REACH } from './shadows.js';
import { TITLE_REACH } from './text-layout.js';

const FLOATS = INSTANCE_BYTES / 4;

/**
 * LargeBricks
 *
 * Usage:  a chunk's large bricks: their indices in it, and the rectangle, from its origin, that
 *         holds them all turned, their shadows and their titles with them.
 */
export interface LargeBricks {
  index: Uint32Array<ArrayBuffer>;
  reach: Rect;
}

/**
 * largeBricks
 *
 * Args:    chunk: a decoded chunk; instances: it in the GPU layout
 * Returns: its large bricks, undefined for a chunk with none
 */
export function largeBricks(chunk: Chunk, instances: ArrayBuffer): LargeBricks | undefined {
  if (chunk.large.index.length === 0) {
    return undefined;
  }

  const floats = new Float32Array(instances);
  const shorts = new Uint16Array(instances);
  const reach = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };

  for (const i of chunk.large.index) {
    const at = i * FLOATS;
    const box = turnedBox({
      x: floats[at] ?? 0,
      y: floats[at + 1] ?? 0,
      width: floats[at + 2] ?? 0,
      height: floats[at + 3] ?? 0,
      angle: angleAt(shorts, i),
    });
    reach.minX = Math.min(reach.minX, box.minX - SHADOW_REACH);
    reach.minY = Math.min(reach.minY, box.minY - Math.max(SHADOW_REACH, TITLE_REACH));
    reach.maxX = Math.max(reach.maxX, box.maxX + SHADOW_REACH);
    reach.maxY = Math.max(reach.maxY, box.maxY + SHADOW_REACH);
  }

  return { index: chunk.large.index.slice(), reach };
}

/**
 * largeMeet
 *
 * Args:    large: a chunk's large bricks, if any; x, y: the chunk's origin; rect: a rectangle of
 *          the board
 * Returns: whether one of them may meet the rectangle
 */
export function largeMeet(
  large: LargeBricks | undefined,
  x: number,
  y: number,
  rect: Rect,
): boolean {
  return (
    large !== undefined &&
    intersects(
      {
        minX: x + large.reach.minX,
        minY: y + large.reach.minY,
        maxX: x + large.reach.maxX,
        maxY: y + large.reach.maxY,
      },
      rect,
    )
  );
}
