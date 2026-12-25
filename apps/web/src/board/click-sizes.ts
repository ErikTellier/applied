// The size a click gives a new brick, by its shape, in board units (the design's). A file of its own, which imports
// nothing of the board: the box of a text (refit.ts), the inspector's shapes and the tools (creation.ts) all read it, and
// from any of them it closed a circle of imports, where a size read too early was undefined.
import {
  SHAPE_DIAMOND,
  SHAPE_ELLIPSE,
  SHAPE_NOTE,
  SHAPE_RECTANGLE,
} from '@applied/contracts/brick';

/** A brick made by a click: its width and height. */
export const CLICK_WIDTH = 176;
export const CLICK_HEIGHT = 72;

/**
 * CLICK_SIZES
 *
 * Usage:  by shape: a rectangle; an ellipse, so its inscribed text holds a line or two; a diamond, for the same reason;
 *         a note, square (docs/specs/note.md). A shape missing takes a size of its own
 */
export const CLICK_SIZES: Readonly<Record<number, { width: number; height: number }>> = {
  [SHAPE_RECTANGLE]: { width: CLICK_WIDTH, height: CLICK_HEIGHT },
  [SHAPE_ELLIPSE]: { width: 160, height: 100 },
  [SHAPE_DIAMOND]: { width: 200, height: 120 },
  [SHAPE_NOTE]: { width: 200, height: 200 },
};
