// A fill as the inspector shows it, in CSS (docs/specs/inspector-looks.md, item 2): in its row's swatch
// and on the bar of its gradient. The board draws it itself (board-bricks.ts), the same way.
import { boardPaints, FILL_ROW } from '../../board/palette-glsl.js';
import { around } from '../../board/fill-list.js';
import type { Fill, GradientStop } from '@applied/contracts/style-more';

// A paint's channels with an opacity over its own, as CSS writes them
function cssAt(rgba: number, percent: number): string {
  const alpha = ((rgba & 0xff) / 255) * (percent / 100);
  const channels = [rgba >>> 24, (rgba >>> 16) & 0xff, (rgba >>> 8) & 0xff].join(' ');
  return `rgb(${channels} / ${alpha.toFixed(3)})`;
}

/**
 * stopCss, stopsCss, fillCss
 *
 * Args:    stop, stops, fill: what is shown
 * Returns: a stop's colour; the stops as a gradient's list in CSS; a fill as a background, none for
 *          a picture
 */
export const stopCss = (stop: Pick<GradientStop, 'color' | 'opacity'>): string =>
  cssAt(boardPaints.rgba(FILL_ROW, stop.color), stop.opacity);

export const stopsCss = (stops: readonly GradientStop[]): string =>
  stops.map((stop) => `${stopCss(stop)} ${String(stop.place)}%`).join(', ');

export function fillCss(fill: Fill): string | undefined {
  switch (fill.kind) {
    case 'colour':
      return boardPaints.css(FILL_ROW, fill.color);
    case 'linear':
      return `linear-gradient(${String(fill.angle)}deg, ${stopsCss(fill.stops)})`;
    case 'radial':
      return `radial-gradient(closest-side, ${stopsCss(fill.stops)})`;
    case 'picture':
      return undefined;
  }
}

/**
 * colourAt
 *
 * Args:    stops: a gradient's; place: in percent
 * Returns: the colour it has there, 0xRRGGBB and opaque: the one a stop added there starts from
 */
export function colourAt(stops: readonly GradientStop[], place: number): number {
  const { from, to, share } = around(stops, place);
  const a = boardPaints.rgba(FILL_ROW, from.color);
  const b = boardPaints.rgba(FILL_ROW, to.color);
  const channel = (shift: number): number => {
    const start = (a >>> shift) & 0xff;
    return Math.round(start + (((b >>> shift) & 0xff) - start) * share) << shift;
  };

  return (channel(24) | channel(16) | channel(8) | 0xff) >>> 0;
}
