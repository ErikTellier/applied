// What a plot entered shows (docs/specs/plots-and-algebra.md, item 14): where its curves are in its block, the range
// the wheel and a drag give it, and the value of a curve under the pointer. Pure: ui/blocks/plot-entry.tsx is moved
// by the hand, the server samples the curves again.
import { INK, type Plot } from '@applied/contracts/plot';
import {
  colorOf,
  isPie,
  partShown,
  plotAreaOf,
  plotIn,
  shownIn,
  ticksOf,
  valueWords,
  type PlotArea,
} from './plots.js';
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
  /** Its colour, as 0xrrggbb. */
  color: number;
  text: string;
}

// What is under the pointer of a cloud or of boxes: its ends across, its height, its foot when it says something, and
// the name of its place
interface Held {
  from: number;
  to: number;
  up: number;
  low?: number;
  curve: number;
  label?: string;
}

// How near a dot is pointed at, as a share of the view
const NEAR = 0.04;

function dotAt(plot: Plot, across: number, up: number): Held | undefined {
  let best: Held | undefined;
  let least = NEAR;

  plot.curves.forEach((stretches, curve) => {
    for (const points of plot.shapes?.[curve]?.kind === 'dots' ? stretches : []) {
      for (let at = 0; at + 1 < points.length; at += 2) {
        const [x = 0, y = 0] = points.subarray(at, at + 2);
        const far = Math.hypot(x - across, y - up);

        if (far < least) {
          least = far;
          best = { from: x, to: x, up: y, curve, ...labelAt(plot, x, x) };
        }
      }
    }
  });

  return best;
}

function boxAt(plot: Plot, across: number, up: number): Held | undefined {
  const zero = Math.min(Math.max(-plot.y[0] / (plot.y[1] - plot.y[0]), 0), 1);

  for (const [curve, stretches] of plot.curves.entries()) {
    for (const points of plot.shapes?.[curve]?.kind === 'boxes' ? stretches : []) {
      for (let at = 0; at + 3 < points.length; at += 4) {
        const [from = 0, low = 0, to = 0, high = 0] = points.subarray(at, at + 4);

        if (from <= across && across <= to) {
          const named = { from, to, curve, ...labelAt(plot, from, to) };
          // A bar stands on zero or hangs from it: its other end is its value
          const [stands, hangs] = [Math.abs(low - zero) < 1e-3, Math.abs(high - zero) < 1e-3];

          if (stands || hangs) {
            return { ...named, up: stands ? high : low };
          }

          return low <= up && up <= high ? { ...named, low, up: high } : undefined;
        }
      }
    }
  }

  return undefined;
}

// The name of the place between two others along x: "" for one that has none
function labelAt(plot: Plot, from: number, to: number): { label?: string } {
  if (!plot.labels?.length) {
    return {};
  }

  const [left, right] = plot.x;
  const middle = left + ((right - left) * (from + to)) / 2;
  return { label: plot.labels.find(({ x }) => Math.abs(x - middle) < 0.3)?.text ?? '' };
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
  // As finely as the axes of a plot of an ordinary size say theirs
  const words = ([from, to]: readonly [number, number], share: number): string =>
    valueWords(from + (to - from) * share, ticksOf(from, to, 6).step, comma);
  const held = dotAt(plot, across, up) ?? boxAt(plot, across, up);

  if (held) {
    const { from, to, label } = held;
    const x =
      label ??
      (from === to ? words(plot.x, from) : `${words(plot.x, from)} – ${words(plot.x, to)}`);
    const y =
      held.low === undefined
        ? words(plot.y, held.up)
        : `${words(plot.y, held.low)} – ${words(plot.y, held.up)}`;
    const text = x === '' ? y : `${x} ; ${y}`;
    return {
      across: (from + to) / 2,
      up: held.up,
      curve: held.curve,
      color: colorOf(plot, held.curve),
      text,
    };
  }

  let best: { up: number; across: number; curve: number } | undefined;

  plot.curves.forEach((stretches, curve) => {
    if ((plot.shapes?.[curve]?.kind ?? 'line') !== 'line' || plot.shapes?.[curve]?.color === INK) {
      return;
    }

    // A circle is over a place twice, or beside it: its nearest point is read
    if (turnsBack(stretches)) {
      const near = nearestOn(stretches, across, up);

      if (near && (!best || near.far < Math.abs(best.up - up))) {
        best = { up: near.up, across: near.across, curve };
      }

      return;
    }

    for (const points of stretches) {
      for (let at = 0; at + 3 < points.length; at += 2) {
        const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points.subarray(at, at + 4);

        if (x0 <= across && across <= x1) {
          const y = x1 > x0 ? y0 + ((y1 - y0) * (across - x0)) / (x1 - x0) : y0;

          if (!best || Math.abs(y - up) < Math.abs(best.up - up)) {
            best = { up: y, across, curve };
          }
        }
      }
    }
  });

  if (!best) {
    return undefined;
  }

  return {
    ...best,
    color: colorOf(plot, best.curve),
    text: `${words(plot.x, best.across)} ; ${words(plot.y, best.up)}`,
  };
}

// Whether a curve goes to the left somewhere, and so is no function of x
const turnsBack = (stretches: readonly Float32Array[]): boolean =>
  stretches.some((points) => {
    for (let at = 2; at < points.length; at += 2) {
      if ((points[at] ?? 0) < (points[at - 2] ?? 0)) {
        return true;
      }
    }

    return false;
  });

function nearestOn(
  stretches: readonly Float32Array[],
  across: number,
  up: number,
): { across: number; up: number; far: number } | undefined {
  let best: { across: number; up: number; far: number } | undefined;

  for (const points of stretches) {
    for (let at = 0; at + 3 < points.length; at += 2) {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = points.subarray(at, at + 4);
      const [dx, dy] = [x1 - x0, y1 - y0];
      const long = dx * dx + dy * dy;
      const along = long > 0 ? ((across - x0) * dx + (up - y0) * dy) / long : 0;
      const part = Math.min(Math.max(along, 0), 1);
      const [x, y] = [x0 + dx * part, y0 + dy * part];
      const far = Math.hypot(x - across, y - up);

      if (!best || far < best.far) {
        best = { across: x, up: y, far };
      }
    }
  }

  return best;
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
 * plotSeen
 *
 * Args:    fields: a block's that shows a plot
 * Returns: the plot as its block shows it; undefined for a block without any
 */
export function plotSeen(fields: PlotFields): Plot | undefined {
  const plot = plotIn(fields.text);
  const { width, height } = areaIn(fields);
  return plot && shownIn(plot, width, height);
}

/**
 * viewSeen
 *
 * Args:    fields: a block's that shows a plot; view: what the server says it holds
 * Returns: the ends its block shows: for a round plot, less than the whole
 */
export function viewSeen(fields: PlotFields, view: PlotView): PlotView {
  const plot = plotIn(fields.text);
  const { width, height } = areaIn(fields);
  const part = plot && partShown(plot, width, height);

  if (!part) {
    return view;
  }

  const [left, right, bottom, top] = view;
  const [wide, tall] = [right - left, top - bottom];
  return [
    left + wide * part[0],
    left + wide * part[1],
    bottom + tall * part[2],
    bottom + tall * part[3],
  ];
}

/**
 * overPlot
 *
 * Args:    fields: a block's that shows a plot; x, y: a point of the board
 * Returns: whether it is over its curves' room, not its title's; never over a pie, whose axes cannot be zoomed
 */
export function overPlot(
  fields: PlotFields & { x: number; y: number; angle: number },
  x: number,
  y: number,
): boolean {
  const plot = plotIn(fields.text);

  if (plot && isPie(plot)) {
    return false;
  }

  const turn = -fields.angle * 2 * Math.PI;
  const dx = x - fields.x - fields.width / 2;
  const dy = y - fields.y - fields.height / 2;
  const area = areaIn(fields);
  const left = dx * Math.cos(turn) - dy * Math.sin(turn) + fields.width / 2 - area.x;
  const top = dx * Math.sin(turn) + dy * Math.cos(turn) + fields.height / 2 - area.y;
  return left >= 0 && top >= 0 && left <= area.width && top <= area.height;
}
