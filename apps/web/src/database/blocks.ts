// The tables and the enums in view, as what draws them and what is under the pointer find them
// (docs/specs/database-diagram.md): in the chunks drawn this frame and in the live layer, as the plots
// are found (board/plot-blocks.ts). A chunk without any is passed over at the cost of one test; what a
// chunk holds is read once and kept with it.
import { CHUNK_SIZE } from '@applied/contracts/chunk';
import type { TypeDef, TableDef } from '@applied/contracts/database';
import { COLOR_OFFSET, INSTANCE_BYTES } from '../board/gpu-layout.js';
import { keyOf, type BakedChunk, type LiveLayer } from '../board/live-layer.js';
import type { Rect } from '../board/rect.js';
import { definitionOf } from './database-store.js';

const FLOATS = INSTANCE_BYTES / 4;

/** A table or an enum in view: its key, its box on the board, its colour, its place in the stacking,
 * the slot of the frame that clips it (0 for none), and what it is. */
export interface SeenBlock {
  key: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: number;
  rank: number;
  clip: number;
  def: TableDef | TypeDef;
}

// The blocks of a chunk, by their places in it, each with its key
interface Found {
  brick: number;
  key: string;
  def: TableDef | TypeDef;
}

// A chunk's blocks, and its instances as they are read, the views made once
interface Held {
  found: readonly Found[];
  floats: Float32Array;
  bytes: Uint8Array;
}

const HELD = new WeakMap<object, Held>();

function blocksIn(chunk: BakedChunk): Held | undefined {
  const { parents, instances } = chunk;

  if (!parents) {
    return undefined;
  }

  let held = HELD.get(parents);

  if (held?.floats.buffer !== instances) {
    const found = parents.definition.flatMap((text, at) => {
      const def = text === '' ? null : definitionOf(text);
      const brick = parents.index[at] ?? 0;
      return def?.kind === 'table' || def?.kind === 'enum' || def?.kind === 'type'
        ? [{ brick, key: keyOf(chunk.ids[brick] ?? 0), def }]
        : [];
    });
    held = { found, floats: new Float32Array(instances), bytes: new Uint8Array(instances) };
    HELD.set(parents, held);
  }

  return held;
}

// The one block told of, written again for each: nothing is made at a frame
const SEEN: SeenBlock = {
  key: '',
  x: 0,
  y: 0,
  width: 0,
  height: 0,
  color: 0,
  rank: 0,
  clip: 0,
  def: { kind: 'enum', schema: '', name: '', purpose: '', state: 'inPlace', values: [] },
};

/**
 * eachBlock
 *
 * Args:    squares: the chunks drawn this frame as squares, undefined far out, where no brick is; live:
 *          the live layer, whose blocks count where no chunk is drawn too (a page just written);
 *          rect: the board's visible rect; show: given each block in view, the same object each time:
 *          what is kept of it is copied
 */
export function eachBlock(
  squares: readonly { cx: number; cy: number }[] | undefined,
  live: LiveLayer,
  rect: Rect,
  show: (block: SeenBlock) => void,
): void {
  if (!squares) {
    return;
  }

  const seen = SEEN;
  const inView = (): boolean =>
    seen.x + seen.width >= rect.minX &&
    seen.x <= rect.maxX &&
    seen.y + seen.height >= rect.minY &&
    seen.y <= rect.maxY;

  for (const { cx, cy } of squares) {
    const chunk = live.chunkAt(cx, cy);
    const held = chunk && blocksIn(chunk);

    if (!held) {
      continue;
    }

    for (const { brick, key, def } of held.found) {
      const at = brick * FLOATS;
      seen.width = held.floats[at + 2] ?? 0;
      seen.height = held.floats[at + 3] ?? 0;
      seen.x = chunk.cx * CHUNK_SIZE + (held.floats[at] ?? 0);
      seen.y = chunk.cy * CHUNK_SIZE + (held.floats[at + 1] ?? 0);

      // None left is drawn by the live layer, or hidden
      if (seen.width > 0 && inView()) {
        seen.key = key;
        seen.color = held.bytes[brick * INSTANCE_BYTES + COLOR_OFFSET] ?? 0;
        seen.rank = chunk.order[brick] ?? 0;
        seen.clip = chunk.frames?.[brick] ?? 0;
        seen.def = def;
        show(seen);
      }
    }
  }

  for (const { key, fields, clip } of live.drawn) {
    if (!fields?.definition) {
      continue;
    }

    seen.x = fields.x;
    seen.y = fields.y;
    seen.width = fields.width;
    seen.height = fields.height;

    if (!inView()) {
      continue;
    }

    const def = definitionOf(fields.definition);

    if (def?.kind === 'table' || def?.kind === 'enum' || def?.kind === 'type') {
      seen.key = key;
      seen.color = fields.color;
      seen.rank = fields.order;
      seen.clip = clip;
      seen.def = def;
      show(seen);
    }
  }
}
