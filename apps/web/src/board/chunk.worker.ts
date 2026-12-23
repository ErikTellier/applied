// The worker that loads chunks (chunk-load.ts): one request, one answer, the instances
// and texts transferred to the main thread rather than copied; a body the decoder refuses (a
// RangeError) answered as unreadable. While a session is recorded, the request carries its mark and the answer
// its times (docs/specs/session-recorder.md): the page's own fetch, which the recorder listens to, is not this one.
import { loadChunk, transfers, type ChunkAnswer, type ChunkRequest } from './chunk-load.js';
import type { WorkerTimes } from '../session/probe.js';

const now = (): number => performance.timeOrigin + performance.now();

// A chunk loaded with the mark given, and when each part of it was done
async function timed(url: string, trace: string, times: WorkerTimes): ReturnType<typeof loadChunk> {
  const chunk = await loadChunk(url, async (address) => {
    times.asked = now();
    const response = await fetch(address, { headers: { traceparent: trace } });
    times.answered = now();
    times.status = response.status;
    times.route = response.headers.get('x-applied-route');
    // Read here, so that what comes after is the decoding alone
    const body = await response.arrayBuffer();
    times.received = now();

    return Object.assign(response, { arrayBuffer: () => Promise.resolve(body) });
  });
  times.decoded = now();

  return chunk;
}

addEventListener('message', (event: MessageEvent<ChunkRequest>) => {
  const { id, url, trace } = event.data;
  const times: WorkerTimes | undefined =
    trace === undefined
      ? undefined
      : { asked: now(), answered: 0, received: 0, decoded: 0, status: 0, route: null };

  (trace !== undefined && times ? timed(url, trace, times) : loadChunk(url)).then(
    (chunk) => {
      const answer: ChunkAnswer = { id, chunk, times };
      postMessage(answer, { transfer: transfers(chunk) });
    },
    (error: unknown) => {
      const answer: ChunkAnswer = {
        id,
        error: String(error),
        unreadable: error instanceof RangeError,
        times,
      };
      postMessage(answer);
    },
  );
});
