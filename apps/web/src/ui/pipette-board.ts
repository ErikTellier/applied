// What the colour picker's pipette (pipette.ts) reads the board through, given by the engine as it starts. Apart from
// the pipette, which comes with the picker: a whiteboard's first script does not carry it.
import type { SeenPaints } from '../board/colour-usage.js';

/**
 * PipetteBoard
 *
 * Usage:  what the engine running reads at a point of the window (its CSS pixels): the element the
 *         board is drawn in, the colour drawn there, and the colours of the object seen there,
 *         undefined where there is none.
 */
export interface PipetteBoard {
  host: HTMLElement;
  pixelAt: (clientX: number, clientY: number) => number | undefined;
  paintsAt: (clientX: number, clientY: number) => SeenPaints | undefined;
}

let board: PipetteBoard | undefined;

/** What reads the board now, undefined while none runs. */
export const pipetteBoard = (): PipetteBoard | undefined => board;

/**
 * setPipetteBoard
 *
 * Args:    reader: what reads the board at a point of the window, undefined when the board stops
 * Purpose: the pipette reads the board's canvas and its objects through it
 */
export function setPipetteBoard(reader: PipetteBoard | undefined): void {
  board = reader;
}
