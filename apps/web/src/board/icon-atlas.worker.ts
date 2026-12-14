// The worker that draws the icons' atlas cells (icon-atlas.ts): one request, one answer, the cell
// drawn with Path2D on an OffscreenCanvas off the main thread (Lucide's strokes, a logo's fill)
// and handed back as an ImageBitmap, transferred rather than copied.
import { drawIconCell, type IconDrawAnswer, type IconDrawRequest } from './icon-atlas.js';

addEventListener('message', (event: MessageEvent<IconDrawRequest>) => {
  const { id, paths, level, fill } = event.data;

  try {
    const canvas = new OffscreenCanvas(level, level);
    const context = canvas.getContext('2d');

    if (!context) {
      throw new Error('No 2D context');
    }

    drawIconCell(context, paths, level, (side) => new OffscreenCanvas(side, side), fill);
    const bitmap = canvas.transferToImageBitmap();
    const answer: IconDrawAnswer = { id, bitmap };
    postMessage(answer, { transfer: [bitmap] });
  } catch (error) {
    const answer: IconDrawAnswer = { id, error: String(error) };
    postMessage(answer);
  }
});
