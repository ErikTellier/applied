// A chunk's texts by cell (docs/specs/brick.md, Front): the texts are drawn a cell at a time
// (2,048 units, some seventy bricks), built when the cell first comes into view close enough to
// read, so a frame never walks a chunk's bricks one by one. A brick belongs to the cell of its
// top-left corner; it reaches MAX_REACH beyond, right and down, TURNED_OVERHANG left and up when
// it is turned (docs/specs/rotation.md), and a frame's title TITLE_REACH up (docs/specs/frames.md).
import { MAX_REACH, TURNED_OVERHANG } from '@applied/contracts/brick';
import { CELL_SIZE, CHUNK_CELLS } from '@applied/contracts/chunk';
import { hasText, type TextBlock } from './chunk-load.js';
import { INSTANCE_BYTES, textBandAt } from './gpu-layout.js';
import type { Rect } from './rect.js';
import { TITLE_REACH } from './text-layout.js';

// The floats of an instance: x, y, width, height, then the fill and style's four bytes
const INSTANCE_FLOATS = INSTANCE_BYTES / 4;

/**
 * textCells
 *
 * Args:    instances: a chunk in the GPU layout; texts: its bricks' texts, in the same order;
 *          textSize: only the texts of this size, when given
 * Returns: the bricks that have a text, by cell (column + row × CHUNK_CELLS), in the chunk's order
 * Purpose: a view far out, where only titles can be read, groups the titles alone: the other
 * bricks are read, not kept
 */
export function textCells(
  instances: ArrayBuffer,
  texts: TextBlock,
  textSize?: number,
): Map<number, number[]> {
  const floats = new Float32Array(instances);
  const bytes = new Uint8Array(instances);
  const cells = new Map<number, number[]>();

  for (let i = 0; i < texts.offsets.length - 1; i++) {
    if (!hasText(texts, i) || (textSize !== undefined && textBandAt(bytes, i) !== textSize)) {
      continue;
    }

    const cell =
      cellIndex(floats[i * INSTANCE_FLOATS]) +
      cellIndex(floats[i * INSTANCE_FLOATS + 1]) * CHUNK_CELLS;
    const bricks = cells.get(cell);

    if (bricks) {
      bricks.push(i);
    } else {
      cells.set(cell, [i]);
    }
  }

  return cells;
}

/**
 * cellInView
 *
 * Args:    cell: a cell's index; view: the part of the board in view, from the chunk's origin
 * Returns: whether some brick of the cell may be in view: the cell, widened by the largest brick
 * turned right and down, by its overhang left, and by a frame's title or its overhang up, meets
 * the view
 */
export function cellInView(cell: number, view: Rect): boolean {
  const minX = (cell % CHUNK_CELLS) * CELL_SIZE;
  const minY = Math.floor(cell / CHUNK_CELLS) * CELL_SIZE;
  const reach = CELL_SIZE + MAX_REACH;

  return (
    minX - TURNED_OVERHANG <= view.maxX &&
    minX + reach >= view.minX &&
    minY - Math.max(TITLE_REACH, TURNED_OVERHANG) <= view.maxY &&
    minY + reach >= view.minY
  );
}

// The column (or row) of a coordinate from the chunk's origin, within the chunk
function cellIndex(value = 0): number {
  return Math.min(Math.max(Math.floor(value / CELL_SIZE), 0), CHUNK_CELLS - 1);
}
