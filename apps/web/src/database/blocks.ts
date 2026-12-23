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

// The blocks of a chunk, by their places in it
interface Found {
  brick: number;
  def: TableDef | TypeDef;
}

const FOUND = new WeakMap<object, readonly Found[]>();
const NONE: readonly Found[] = [];

function blocksIn({ parents }: BakedChunk): readonly Found[] {
  if (!parents) {
    return NONE;
  }

  let found = FOUND.get(parents);

  if (!found) {
    found = parents.definition.flatMap((text, at) => {
      const def = text === '' ? null : definitionOf(text);
      return def?.kind === 'table' || def?.kind === 'enum' || def?.kind === 'type'
        ? [{ brick: parents.index[at] ?? 0, def }]
        : [];
    });
    FOUND.set(parents, found);
  }

  return found;
}

/**
 * eachBlock
 *
 * Args:    squares: the chunks drawn this frame as squares, undefined far out, where no brick is; live:
 *          the live layer, whose blocks count where no chunk is drawn too (a page just written);
 *          rect: the board's visible rect; show: given each block in view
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

  const seen = (block: SeenBlock): void => {
    const { x, y, width, height } = block;

    if (x + width >= rect.minX && x <= rect.maxX && y + height >= rect.minY && y <= rect.maxY) {
      show(block);
    }
  };

  for (const { cx, cy } of squares) {
    const chunk = live.chunkAt(cx, cy);
    const found = chunk ? blocksIn(chunk) : NONE;

    if (!chunk || found.length === 0) {
      continue;
    }

    const floats = new Float32Array(chunk.instances);
    const bytes = new Uint8Array(chunk.instances);

    for (const { brick, def } of found) {
      const at = brick * FLOATS;
      const width = floats[at + 2] ?? 0;

      // None left is drawn by the live layer, or hidden
      if (width > 0) {
        seen({
          key: keyOf(chunk.ids[brick] ?? 0),
          x: chunk.cx * CHUNK_SIZE + (floats[at] ?? 0),
          y: chunk.cy * CHUNK_SIZE + (floats[at + 1] ?? 0),
          width,
          height: floats[at + 3] ?? 0,
          color: bytes[brick * INSTANCE_BYTES + COLOR_OFFSET] ?? 0,
          rank: chunk.order[brick] ?? 0,
          clip: chunk.frames?.[brick] ?? 0,
          def,
        });
      }
    }
  }

  for (const { key, fields, clip } of live.drawn) {
    const def = fields?.definition ? definitionOf(fields.definition) : null;

    if (fields && (def?.kind === 'table' || def?.kind === 'enum' || def?.kind === 'type')) {
      const { x, y, width, height, color, order } = fields;
      seen({ key, x, y, width, height, color, rank: order, clip, def });
    }
  }
}
