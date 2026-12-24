// The lines from a view to what it reads (docs/specs/database-behaviour.md, item 3), shown only while the view is
// pointed at or selected, so that a page keeps the relations of its data as its only lines. A relation is an
// arrow of the board, saved with it; these are of the moment, so they are one element over the canvas, written
// again only when a block they join has moved, and placed again only when the view has. Without any, a frame
// costs one test. Where a line goes is worked out apart from the page (viewLine), so that it is unit tested.
import { EDGE, HEADER, ROW } from '@applied/contracts/database-layout';
import type { View, Viewport } from '../board/camera.js';

/** A block's box on the board. */
interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A line, by its corners, x then y: from the view to the edge of what it reads, where its dot is. */
export type Corners = readonly (readonly [x: number, y: number])[];

// How far from the blocks' sides a line goes round them, its corners, its dot, as drawn
const ROUND = 10;
const CORNER = 6;
const DOT = 3.5;
// The dot's least radius on the screen, in CSS pixels
const DOT_PX = 2.5;
const SVG = 'http://www.w3.org/2000/svg';

// How far down a block its first row is: its middle when it shows none
const firstRow = ({ height }: Box): number =>
  height >= HEADER + EDGE * 2 + ROW ? HEADER + EDGE + ROW / 2 : height / 2;

// Where a line reaches what is read: between its second row and its third, or as near as it has rows, so that
// it never looks like a relation, which goes to a column
const reached = ({ height }: Box): number => {
  const rows = Math.round((height - HEADER - EDGE * 2) / ROW);
  return rows >= 1 ? HEADER + EDGE + Math.min(2, Math.floor(rows / 2)) * ROW : height / 2;
};

/**
 * viewLine
 *
 * Args:    from: a view; to: a table or a view it reads
 * Returns: the line between the row of what the view reads and the edge of that one: across, between two that
 *          stand apart; by the left, around the two, when one is over the other
 */
export function viewLine(from: Box, to: Box): Corners {
  const [start, end] = [from.y + firstRow(from), to.y + reached(to)];
  const right = from.x + from.width + ROUND * 2 <= to.x;
  const left = to.x + to.width + ROUND * 2 <= from.x;

  if (!right && !left) {
    const side = Math.min(from.x, to.x) - ROUND;
    return [
      [from.x, start],
      [side, start],
      [side, end],
      [to.x, end],
    ];
  }

  const [out, into] = right ? [from.x + from.width, to.x] : [from.x, to.x + to.width];
  // Beside the view rather than halfway: what is between the two is then met by one stroke across
  const turn = right ? out + ROUND : out - ROUND;
  return [
    [out, start],
    [turn, start],
    [turn, end],
    [into, end],
  ];
}

/**
 * roundedPath
 *
 * Args:    corners: a line's; x, y: the origin it is written from
 * Returns: the path of an SVG element, its corners round as far as their sides let them
 */
export function roundedPath(corners: Corners, x: number, y: number): string {
  const at = (px: number, py: number): string => `${String(px - x)} ${String(py - y)}`;
  let path = '';

  for (const [i, [px, py]] of corners.entries()) {
    const [before, after] = [corners[i - 1], corners[i + 1]];

    if (!before || !after) {
      path += `${before ? 'L' : 'M'}${at(px, py)}`;
      continue;
    }

    const [into, out] = [
      Math.hypot(px - before[0], py - before[1]),
      Math.hypot(after[0] - px, after[1] - py),
    ];
    const radius = Math.min(CORNER, into / 2, out / 2);

    if (radius <= 0) {
      continue;
    }

    const toward = ([qx, qy]: readonly [number, number], length: number): string =>
      at(px + ((qx - px) * radius) / length, py + ((qy - py) * radius) / length);
    path += `L${toward(before, into)}Q${at(px, py)} ${toward(after, out)}`;
  }

  return path;
}

// A line shown: its elements, and the two boxes it was written for
interface Shown {
  path: SVGPathElement;
  dot: SVGCircleElement;
  boxes: Float64Array;
}

/**
 * ViewLines
 *
 * Usage:  `pairs` is which to show, by the keys of the blocks; draw() at each frame of the board; destroy().
 */
export class ViewLines {
  private readonly root = document.createElementNS(SVG, 'svg');
  private readonly group = document.createElementNS(SVG, 'g');
  private shown: Shown[] = [];
  private joined: readonly (readonly [view: string, read: string])[] = [];
  // The origin the paths are written from: numbers as large as the board's lose their fractions there
  private originX = 0;
  private originY = 0;
  private anchored = false;
  private readonly placed = { x: NaN, y: NaN, scale: NaN };

  /** Args: canvas: the board's, under the lines */
  constructor(canvas: HTMLCanvasElement) {
    const { root, group } = this;
    root.setAttribute('aria-hidden', 'true');
    root.dataset['testid'] = 'view-lines';
    Object.assign(root.style, {
      position: 'absolute',
      inset: '0',
      width: '100%',
      height: '100%',
      overflow: 'hidden',
      pointerEvents: 'none',
      display: 'none',
    });
    group.setAttribute('fill', 'none');
    group.setAttribute('stroke', 'var(--color-accent, #2563eb)');
    group.setAttribute('stroke-width', '1.5');
    root.append(group);
    canvas.after(root);
  }

  set pairs(pairs: readonly (readonly [view: string, read: string])[]) {
    const same =
      pairs.length === this.joined.length &&
      pairs.every(([view, read], i) => {
        const was = this.joined[i];
        return was?.[0] === view && was[1] === read;
      });

    if (!same) {
      this.joined = pairs;
      this.make();
    }
  }

  /** Whether there is none to show, and nothing to draw at a frame. */
  get none(): boolean {
    return this.joined.length === 0;
  }

  /**
   * draw
   *
   * Args:    view, viewport: the board's; boxOf: a block's box by its key, as it is drawn now
   * Purpose: the lines where their blocks are; nothing is written when neither they nor the view moved
   */
  draw(view: View, viewport: Viewport, boxOf: (key: string) => Box | undefined): void {
    const { joined, placed, shown } = this;

    // By their places: nothing is made at a frame
    for (let i = 0; i < shown.length; i += 1) {
      const pair = joined[i];
      const one = shown[i];
      const from = pair && boxOf(pair[0]);
      const to = pair && boxOf(pair[1]);

      if (one && from && to) {
        this.write(one, from, to);
      }
    }

    const x = (this.originX - view.centerX) * view.scale + viewport.width / 2;
    const y = (this.originY - view.centerY) * view.scale + viewport.height / 2;

    if (x !== placed.x || y !== placed.y || view.scale !== placed.scale) {
      placed.x = x;
      placed.y = y;
      this.group.setAttribute(
        'transform',
        `translate(${String(x)} ${String(y)}) scale(${String(view.scale)})`,
      );

      if (view.scale !== placed.scale) {
        placed.scale = view.scale;

        for (const { dot } of this.shown) {
          dot.setAttribute('r', this.radius);
        }
      }
    }
  }

  destroy(): void {
    this.root.remove();
  }

  private get radius(): string {
    return String(Math.max(DOT, DOT_PX / (this.placed.scale || 1)));
  }

  private make(): void {
    this.shown = this.joined.map(() => {
      const path = document.createElementNS(SVG, 'path');
      const dot = document.createElementNS(SVG, 'circle');
      // As thick at any zoom
      path.setAttribute('vector-effect', 'non-scaling-stroke');
      dot.setAttribute('fill', 'var(--color-accent, #2563eb)');
      dot.setAttribute('stroke', 'none');
      dot.setAttribute('r', this.radius);
      return { path, dot, boxes: new Float64Array(8).fill(NaN) };
    });
    this.group.replaceChildren(...this.shown.flatMap(({ path, dot }) => [path, dot]));
    this.root.style.display = this.shown.length === 0 ? 'none' : 'block';
    this.placed.x = NaN;
    this.anchored = false;
  }

  private write({ path, dot, boxes }: Shown, from: Box, to: Box): void {
    if (
      boxes[0] === from.x &&
      boxes[1] === from.y &&
      boxes[2] === from.width &&
      boxes[3] === from.height &&
      boxes[4] === to.x &&
      boxes[5] === to.y &&
      boxes[6] === to.width &&
      boxes[7] === to.height
    ) {
      return;
    }

    // Of the first line written: all of them are placed together
    if (!this.anchored) {
      this.anchored = true;
      this.originX = from.x;
      this.originY = from.y;
    }

    boxes.set([from.x, from.y, from.width, from.height, to.x, to.y, to.width, to.height]);
    const corners = viewLine(from, to);
    const end = corners[corners.length - 1] ?? [0, 0];
    path.setAttribute('d', roundedPath(corners, this.originX, this.originY));
    dot.setAttribute('cx', String(end[0] - this.originX));
    dot.setAttribute('cy', String(end[1] - this.originY));
  }
}
