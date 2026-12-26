// The frames in no frame of the chunks loaded, read in their bytes once: what may be a screen
// (docs/specs/one-simple-app.md, C), without going through the bricks of a large board again.
import { SHAPE_FRAME } from '@applied/contracts/brick';
import { shapeAt } from './gpu-layout.js';
import type { BakedChunk } from './live-layer.js';

// The frames in no frame each chunk holds, read in its bytes once
const framesOf = new WeakMap<ArrayBuffer, readonly string[]>();

/**
 * topFrames
 *
 * Args:    chunks: those loaded
 * Returns: the keys of the frames they hold that were in no frame when they were baked
 */
export function topFrames(chunks: Iterable<BakedChunk>): string[] {
  const keys: string[] = [];

  for (const chunk of chunks) {
    let held = framesOf.get(chunk.instances);

    if (!held) {
      const { parents } = chunk;
      const inFrame = new Set<number>();

      for (let n = 0; n < (parents?.index.length ?? 0); n += 1) {
        if ((parents?.id[n] ?? 0) !== 0) {
          inFrame.add(parents?.index[n] ?? 0);
        }
      }

      const bytes = new Uint8Array(chunk.instances);
      const found: string[] = [];

      for (let i = 0; i < chunk.ids.length; i += 1) {
        if (shapeAt(bytes, i) === SHAPE_FRAME && !inFrame.has(i)) {
          found.push(`#${String(chunk.ids[i] ?? 0)}`);
        }
      }

      held = found;
      framesOf.set(chunk.instances, held);
    }

    for (const key of held) {
      keys.push(key);
    }
  }

  return keys;
}
