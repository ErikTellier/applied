// Baking the preview off the API's thread (docs/specs/live-layer.md, API): painting and encoding
// the atlas takes from a fraction of a second (a few tiles) to several (the whole board), too
// long for the thread that answers the requests. A job runs in a worker thread of its own, its
// columns moved there rather than copied; from the sources (the tests), where there is no built
// worker to start, it runs in this thread.
import { Worker } from 'node:worker_threads';
import { allocateBricks, type Bricks } from '@applied/contracts/brick';
import { bakePreview, patchPreview, type BakedPreview } from './board.bake.js';

/**
 * PreviewBricks
 *
 * Usage:  the columns of the bricks the preview reads, in id order.
 */
export interface PreviewBricks {
  x: Float32Array<ArrayBuffer>;
  y: Float32Array<ArrayBuffer>;
  width: Float32Array<ArrayBuffer>;
  height: Float32Array<ArrayBuffer>;
  fill: Uint8Array<ArrayBuffer>;
}

/**
 * PreviewJob
 *
 * Usage:  the whole preview baked from every brick; or the atlas as baked last with the tiles
 * of some chunks painted again, from the bricks around them (patchPreview).
 */
export type PreviewJob =
  | { kind: 'whole'; bricks: PreviewBricks }
  | {
      kind: 'patch';
      preview: BakedPreview;
      bricks: PreviewBricks;
      places: { cx: number; cy: number }[];
    };

// The worker, built next to this file
const WORKER = new URL('./board.preview.worker.js', import.meta.url);

/**
 * runPreviewJob
 *
 * Args:    job
 * Returns: the atlas baked (null for a board without bricks, or a patch the atlas cannot hold:
 * the whole preview is to bake then), in this thread
 */
export function runPreviewJob(job: PreviewJob): BakedPreview | null {
  const bricks = toBricks(job.bricks);

  if (job.kind === 'whole') {
    return bakePreview(bricks);
  }

  // A Buffer crosses to a worker as a plain Uint8Array
  const png = Buffer.from(
    job.preview.png.buffer,
    job.preview.png.byteOffset,
    job.preview.png.length,
  );
  return patchPreview({ ...job.preview, png }, bricks, job.places);
}

/**
 * bakeOffThread
 *
 * Args:    job: its columns are moved to the worker, unusable here after
 * Returns: runPreviewJob's result, from a worker thread
 */
export async function bakeOffThread(job: PreviewJob): Promise<BakedPreview | null> {
  if (!import.meta.url.endsWith('.js')) {
    return runPreviewJob(job);
  }

  const { x, y, width, height, fill } = job.bricks;
  const result = await new Promise<BakedPreview | null>((resolve, reject) => {
    const worker = new Worker(WORKER, {
      workerData: job,
      transferList: [x.buffer, y.buffer, width.buffer, height.buffer, fill.buffer],
    });
    worker.once('message', resolve);
    worker.once('error', reject);
    worker.once('exit', (code) => {
      reject(new Error(`The preview's worker stopped with code ${String(code)}`));
    });
  });

  return (
    result && {
      ...result,
      png: Buffer.from(result.png.buffer, result.png.byteOffset, result.png.length),
    }
  );
}

// The preview's columns as the bricks bakePreview reads
function toBricks(columns: PreviewBricks): Bricks {
  const bricks = allocateBricks(columns.x.length);
  bricks.x.set(columns.x);
  bricks.y.set(columns.y);
  bricks.width.set(columns.width);
  bricks.height.set(columns.height);
  bricks.fill.set(columns.fill);
  return bricks;
}
