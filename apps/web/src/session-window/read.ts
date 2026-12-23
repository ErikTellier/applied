// The worker that reads recordings (read.worker.ts) asked one thing, then let go: what it read is the size of
// the recording, and a next one starts from nothing.
import type { Told, Wanted } from './read.worker.js';

type Answer<W extends Wanted> = Extract<
  Told,
  W extends { what: 'read' }
    ? { recording: unknown }
    : W extends { what: 'compare' }
      ? { compared: unknown }
      : { slow: number }
>;

/**
 * readBeside
 *
 * Args:    wanted: what is asked; signal: gives it up
 * Returns: the answer; rejects, in words, when the recording cannot be read
 */
export function readBeside<W extends Wanted>(wanted: W, signal?: AbortSignal): Promise<Answer<W>> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./read.worker.ts', import.meta.url), { type: 'module' });
    const end = (): void => {
      worker.terminate();
    };
    signal?.addEventListener('abort', end);
    worker.addEventListener('message', ({ data }: MessageEvent<Told>) => {
      end();

      if ('failed' in data) {
        reject(new Error(data.failed));
      } else {
        // The worker answers what it was asked
        resolve(data as Answer<W>);
      }
    });
    worker.addEventListener('error', () => {
      end();
      reject(new Error('The recording could not be read.'));
    });
    worker.postMessage(wanted);
  });
}
