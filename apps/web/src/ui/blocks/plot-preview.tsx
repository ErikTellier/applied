// The curve of a formula as it is typed (docs/specs/plots-and-algebra.md, item 6), under its field: the same squares,
// axes, curves and words as the block will show (plots.ts), drawn in SVG, small.
import { memo, useMemo, type ReactElement } from 'react';
import {
  FILLED_SLICE,
  marksOf,
  NUMBER_SIZE,
  plotIn,
  SEGMENT_FLOATS,
  segmentsOf,
  shownIn,
} from '../../board/plots.js';
import { PLOT_MARK } from '@applied/contracts/rich-text';

const WIDTH = 236;
const HEIGHT = 150;
const ANCHORS = { 0: 'start', 0.5: 'middle', 1: 'end' } as const;

/**
 * PlotPreview
 *
 * Args:    plot: the plot tried, as the server wrote it (LineResult.plot)
 * Returns: its drawing; nothing for one that cannot be read
 */
export const PlotPreview = memo(function PlotPreview({
  plot: written,
}: {
  plot: string;
}): ReactElement | null {
  const drawn = useMemo(() => {
    const whole = plotIn(`${PLOT_MARK}${written}`);
    const plot = whole && shownIn(whole, WIDTH, HEIGHT);
    return plot && { paths: pathsOf(plot), marks: marksOf(plot, WIDTH, HEIGHT) };
  }, [written]);

  if (!drawn) {
    return null;
  }

  return (
    <svg
      className="plot-preview"
      role="img"
      aria-label="Its curve"
      viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
    >
      {drawn.paths.map(({ d, width, color }, at) => (
        <path
          key={at}
          d={d}
          {...(width < 0 ? { fill: color, stroke: 'none' } : { stroke: color, strokeWidth: width })}
        />
      ))}
      {drawn.marks.map(({ text, x, y, anchor }, at) => (
        <text
          key={at}
          x={x}
          y={y}
          fontSize={NUMBER_SIZE}
          dominantBaseline="central"
          textAnchor={ANCHORS[anchor as keyof typeof ANCHORS]}
        >
          {text}
        </text>
      ))}
    </svg>
  );
});

// A slice of a disc: its centre, its radius, where it starts and its share, in turns clockwise from the top. A whole
// disc is two halves, as an arc cannot end where it starts
function sliceOf(x: number, y: number, r: number, start: number, share: number): string {
  if (share > 0.999) {
    return sliceOf(x, y, r, start, 0.5) + sliceOf(x, y, r, start + 0.5, 0.5);
  }

  const at = (turn: number): string => {
    const angle = turn * 2 * Math.PI;
    return `${(x + Math.sin(angle) * r).toFixed(1)} ${(y - Math.cos(angle) * r).toFixed(1)}`;
  };
  const size = r.toFixed(1);
  const large = share > 0.5 ? '1' : '0';
  return `M${x.toFixed(1)} ${y.toFixed(1)}L${at(start)}A${size} ${size} 0 ${large} 1 ${at(start + share)}Z`;
}

// The segments as few paths, those of one ink and one width that follow one another together
function pathsOf(
  plot: Parameters<typeof segmentsOf>[0],
): { d: string; width: number; color: string }[] {
  const segments = segmentsOf(plot, { x: 0, y: 0, width: WIDTH, height: HEIGHT });
  const paths: { d: string; width: number; color: string }[] = [];

  for (let at = 0; at < segments.length; at += SEGMENT_FLOATS) {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0, width = 1, ink = 0] = segments.subarray(
      at,
      at + SEGMENT_FLOATS,
    );
    const color = `#${ink.toString(16).padStart(6, '0')}`;
    const last = paths.at(-1);
    const d =
      width <= FILLED_SLICE
        ? sliceOf(x0, y0, x1, y1, FILLED_SLICE - width)
        : width < 0
          ? `M${x0.toFixed(1)} ${y0.toFixed(1)}H${x1.toFixed(1)}V${y1.toFixed(1)}H${x0.toFixed(1)}Z`
          : `M${x0.toFixed(1)} ${y0.toFixed(1)}L${x1.toFixed(1)} ${y1.toFixed(1)}`;

    if (last?.color === color && last.width === width) {
      last.d += d;
    } else {
      paths.push({ d, width, color });
    }
  }

  return paths;
}
