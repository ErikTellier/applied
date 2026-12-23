// Where a plot is in its block, whatever it draws (docs/specs/plots-and-algebra.md, item 14): what a pointer over it asks.
import { plotAreaOf, type PlotArea } from './plots.js';
import { textSharesOf, textSizeOf } from './text-layout.js';

/** What the place of a plot in its block depends on. */
export interface PlotFields {
  text: string;
  width: number;
  height: number;
  shape: number;
  look?: number;
  textSize: number;
}

/**
 * areaIn
 *
 * Args:    fields: a block's that shows a plot
 * Returns: where its curves are, from its top-left corner, in board units
 */
export const areaIn = ({ text, width, height, shape, look, textSize }: PlotFields): PlotArea =>
  plotAreaOf(text, width, height, textSizeOf(textSize), textSharesOf(shape, look ?? 0), 0);

/**
 * overArea
 *
 * Args:    fields: a block's that shows a plot; x, y: a point of the board
 * Returns: whether it is over its plot's room, not its title's
 */
export function overArea(
  fields: PlotFields & { x: number; y: number; angle: number },
  x: number,
  y: number,
): boolean {
  const turn = -fields.angle * 2 * Math.PI;
  const dx = x - fields.x - fields.width / 2;
  const dy = y - fields.y - fields.height / 2;
  const area = areaIn(fields);
  const left = dx * Math.cos(turn) - dy * Math.sin(turn) + fields.width / 2 - area.x;
  const top = dx * Math.sin(turn) + dy * Math.cos(turn) + fields.height / 2 - area.y;
  return left >= 0 && top >= 0 && left <= area.width && top <= area.height;
}
