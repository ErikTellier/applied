// What a plot entered shows (docs/specs/plots-and-algebra.md, item 14): where its curves are in its block, the range
// the wheel and a drag give it, and the value of a curve under the pointer. Pure: ui/blocks/plot-entry.tsx is moved
// by the hand, the server samples the curves again.
import type { Plot } from '@applied/contracts/plot';
import { plotAreaOf, ticksOf, valueWords, type PlotArea } from './plots.js';
import { textSharesOf, textSizeOf } from './text-layout.js';

/** The ends of x, then those of y, in the SI's units, as the server keeps them. */
export type PlotView = readonly [left: number, right: number, bottom: number, top: number];

// The least a side is beside its distance from zero (crates/applied-formulas/src/plot.rs, with some room), and how
// far a view goes
const LEAST_SIDE = 1e-8;
const FARTHEST = 1e12;

const drawable = (low: number, high: number): boolean =>
  high - low > Math.max(Math.abs(low), Math.abs(high)) * LEAST_SIDE &&
  Math.max(Math.abs(low), Math.abs(high)) < FARTHEST;

const kept = (view: PlotView, next: PlotView): PlotView =>
  drawable(next[0], next[1]) && drawable(next[2], next[3]) ? next : view;

/**
 * zoomedView
 *
 * Args:    view: what is shown; across, up: the place that stays still, as shares from the bottom-left corner; times:
 *          how much more is shown, under 1 to come nearer
 * Returns: the view; the same one past what can be drawn
 */
export function zoomedView(view: PlotView, across: number, up: number, times: number): PlotView {
  const [left, right, bottom, top] = view;
  const x = left + (right - left) * across;
  const y = bottom + (top - bottom) * up;
  return kept(view, [
    x - (x - left) * times,
    x + (right - x) * times,
    y - (y - bottom) * times,
    y + (top - y) * times,
  ]);
}

/**
 * pannedView
 *
 * Args:    view: what is shown; across, up: how far the hand drew it, as shares of its sides
 * Returns: the view; the same one past what can be drawn
 */
export function pannedView(view: PlotView, across: number, up: number): PlotView {
  const [left, right, bottom, top] = view;
  const x = (right - left) * across;
  const y = (top - bottom) * up;
  return kept(view, [left - x, right - x, bottom - y, top - y]);
}

/** A curve's value under the pointer: its place as shares from the bottom-left corner, its curve, and its words. */
export interface PlotReading {
  across: number;
  up: number;
  curve: number;
  text: string;
}

/**
 * readingAt
 *
 * Args:    plot: the one shown; across, up: the pointer, as shares from the bottom-left corner; comma: whether its
 *          numbers have one, this PC's way when left out
 * Returns: the value there of the curve nearest to the pointer, up or down; undefined where none has one
 */
export function readingAt(
  plot: Plot,
  across: number,
  up: number,
  comma?: boolean,
): PlotReading | undefined {
  let best: { up: number; curve: number } | undefined;

  plot.curves.forEach((stretches, curve) => {
    for (const points of stretches) {
      for (let at = 0; at + 3 < points.length; at += 2) {
        const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points.subarray(at, at + 4);

        if (x0 <= across && across <= x1) {
          const y = x1 > x0 ? y0 + ((y1 - y0) * (across - x0)) / (x1 - x0) : y0;

          if (!best || Math.abs(y - up) < Math.abs(best.up - up)) {
            best = { up: y, curve };
          }
        }
      }
    }
  });

  if (!best) {
    return undefined;
  }

  // As finely as the axes of a plot of an ordinary size say theirs
  const words = ([from, to]: readonly [number, number], share: number): string =>
    valueWords(from + (to - from) * share, ticksOf(from, to, 6).step, comma);
  return { across, ...best, text: `${words(plot.x, across)} ; ${words(plot.y, best.up)}` };
}

/** What the place of a plot in its block depends on. */
interface PlotFields {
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
 * overPlot
 *
 * Args:    fields: a block's that shows a plot; x, y: a point of the board
 * Returns: whether it is over its curves' room, not its title's
 */
export function overPlot(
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
