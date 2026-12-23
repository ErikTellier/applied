// The surface of a formula as it is typed (docs/specs/plots-and-algebra.md, items 6 and 15c), under its field: the same
// box, axes, colours and words as the block will show, drawn in SVG, small: its cells from the furthest to the nearest.
import { memo, useMemo, type ReactElement } from 'react';
import { PLOT_MARK } from '@applied/contracts/rich-text';
import {
  FLAT_FLOATS,
  flatOf,
  frameOf,
  MOST_FLAT,
  placeAt,
  RAMPS,
  surfaceIn,
  wordsOf,
  type Frame,
  type SeenSurface,
} from '../../board/surfaces.js';

const WIDTH = 236;
const HEIGHT = 180;
const ANCHORS = { 0: 'start', 0.5: 'middle', 1: 'end' } as const;
// The most cells a side: more would be elements smaller than what is seen of them
const CELLS = 24;

/**
 * SurfacePreview
 *
 * Args:    plot: the surface tried, as the server wrote it (LineResult.plot)
 * Returns: its drawing; nothing for one that cannot be read
 */
export const SurfacePreview = memo(function SurfacePreview({
  plot,
}: {
  plot: string;
}): ReactElement | null {
  const drawn = useMemo(() => {
    const seen = surfaceIn(`${PLOT_MARK}${plot}`);
    const frame = seen && frameOf(seen, WIDTH, HEIGHT);
    return (
      frame && {
        flat: flatPaths(seen, frame),
        cells: cellsOf(seen, frame),
        words: wordsOf(seen, frame),
      }
    );
  }, [plot]);

  if (!drawn) {
    return null;
  }

  return (
    <svg
      className="plot-preview surface-preview"
      role="img"
      aria-label="Its surface"
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
    >
      {[...drawn.flat, ...drawn.cells].map(({ d, color, edge }, at) => (
        <path key={at} d={d} style={{ fill: color, stroke: edge, strokeWidth: 0.5 }} />
      ))}
      {drawn.words.flatMap(({ size, medium, italic, marks }, set) =>
        marks.map(({ text, x, y, anchor }, at) => (
          <text
            key={`${String(set)}-${String(at)}`}
            x={x}
            y={y}
            fontSize={size}
            fontStyle={italic ? 'italic' : undefined}
            style={medium ? { fontWeight: 500 } : undefined}
            dominantBaseline="central"
            textAnchor={ANCHORS[anchor as keyof typeof ANCHORS]}
          >
            {text}
          </text>
        )),
      )}
    </svg>
  );
});

interface Cell {
  d: string;
  color: string;
  edge: string;
}

const css = (color: readonly number[]): string => `rgb(${color.map(Math.round).join(' ')})`;

// The floor, the axes and the names' colours, one path a colour in the order they are drawn
function flatPaths(seen: SeenSurface, frame: Frame): Cell[] {
  const flat = new Float32Array(MOST_FLAT * FLAT_FLOATS);
  const corners = flatOf(seen, frame, { floor: true, axes: frame.numbered, least: 1 }, flat);
  const paths: Cell[] = [];

  for (let at = 0; at < corners; at += 3) {
    const from = at * FLAT_FLOATS;
    const color = css([...flat.subarray(from + 3, from + 6)].map((one) => one * 255));
    const points = [0, 1, 2].map((i) => {
      const own = from + i * FLAT_FLOATS;
      return `${(flat[own] ?? 0).toFixed(1)} ${(flat[own + 1] ?? 0).toFixed(1)}`;
    });
    const d = `M${points.join('L')}Z`;
    const last = paths.at(-1);

    if (last?.color === color) {
      last.d += d;
    } else {
      paths.push({ d, color, edge: 'none' });
    }
  }

  return paths;
}

// The cells whose four corners are there, the furthest first, each of the colour of its middle under the same light
function cellsOf(seen: SeenSurface, frame: Frame): Cell[] {
  const cells: (Cell & { far: number })[] = [];
  const place = [0, 0, 0];

  for (const { side, spots, faces, color, cuts, joined } of seen.surface.parts) {
    const ramp = RAMPS[color % RAMPS.length] ?? [];
    const step = Math.max(Math.ceil((side - 1) / CELLS), 1);
    const cut = new Set(cuts.edges);

    for (let row = 0; row < side - 1; row += step) {
      for (let column = 0; column < side - 1; column += step) {
        const [below, beside] = [Math.min(row + step, side - 1), Math.min(column + step, side - 1)];
        const nodes = [
          row * side + column,
          row * side + beside,
          below * side + beside,
          below * side + column,
        ];

        // Nothing is drawn over a hole, nor over a step
        if (
          nodes.some((node) => Number.isNaN(spots[3 * node] ?? NaN)) ||
          isCut(cut, side, row, below, column, beside)
        ) {
          continue;
        }

        const points = nodes.map((node) => {
          placeAt(
            frame,
            spots[3 * node] ?? 0,
            spots[3 * node + 1] ?? 0,
            Math.min(Math.max(spots[3 * node + 2] ?? 0, 0), 1),
            place,
          );
          return [place[0] ?? 0, place[1] ?? 0, place[2] ?? 0] as const;
        });
        const mean = (of: (nth: number) => number): number => (of(0) + of(1) + of(2) + of(3)) / 4;
        const node = nodes[0] ?? 0;
        const own = shaded(
          ramp,
          mean((nth) => spots[3 * (nodes[nth] ?? 0) + 2] ?? 0),
          [faces[3 * node] ?? 0, faces[3 * node + 1] ?? 0, faces[3 * node + 2] ?? 1],
          frame,
          joined[0] && joined[1],
        );
        cells.push({
          d: `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}Z`,
          color: css(own),
          edge: css(own.map((one, i) => one + ((ramp[3]?.[i] ?? 0) * 0.75 - one) * 0.35)),
          far: mean((nth) => points[nth]?.[2] ?? 0),
        });
      }
    }
  }

  return cells.sort((a, b) => b.far - a.far);
}

// Whether an edge between those nodes is cut
function isCut(
  cut: ReadonlySet<number>,
  side: number,
  row: number,
  below: number,
  column: number,
  beside: number,
): boolean {
  for (let y = row; y <= below && cut.size > 0; y++) {
    for (let x = column; x <= beside; x++) {
      if (
        (x < beside && cut.has(y * (side - 1) + x)) ||
        (y < below && cut.has(side * (side - 1) + y * side + x))
      ) {
        return true;
      }
    }
  }

  return false;
}

// The colour of a height under the board's own light (board-surfaces.ts)
function shaded(
  ramp: readonly (readonly number[])[],
  height: number,
  [x, y, z]: readonly [number, number, number],
  { turn, tilt }: Frame,
  closed: boolean,
): number[] {
  const deep = x * turn[0] + y * turn[1];
  const way = [
    x * turn[1] - y * turn[0],
    z * tilt[1] + deep * tilt[0],
    z * tilt[0] - deep * tilt[1],
  ];
  const under = (way[2] ?? 0) < 0;
  const [across = 0, up = 0, near = 0] = way.map((one) => (under ? -one : one));
  const light = Math.max(across * -0.462 + up * 0.693 + near * 0.554, 0);
  const place = Math.min(Math.max(height, 0), 1) * 3;
  const step = Math.min(Math.floor(place), 2);
  return [0, 1, 2].map((i) => {
    const [from, to] = [ramp[step]?.[i] ?? 0, ramp[step + 1]?.[i] ?? 0];
    const own = Math.min((from + (to - from) * (place - step)) * (0.8 + 0.26 * light), 255);
    return under && !closed ? own + ((([140, 148, 163] as const)[i] ?? 0) - own) * 0.5 : own;
  });
}
