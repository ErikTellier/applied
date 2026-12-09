// The worker that loads chunks (chunk-load.ts): one request, one answer, the instances
// and texts transferred to the main thread rather than copied; a body the decoder refuses (a
// RangeError) answered as unreadable.
import { loadChunk, transfers, type ChunkAnswer, type ChunkRequest } from './chunk-load.js';

addEventListener('message', (event: MessageEvent<ChunkRequest>) => {
  const { id, url } = event.data;

  loadChunk(url).then(
    (chunk) => {
      const answer: ChunkAnswer = { id, chunk };
      postMessage(answer, { transfer: transfers(chunk) });
    },
    (error: unknown) => {
      const answer: ChunkAnswer = {
        id,
        error: String(error),
        unreadable: error instanceof RangeError,
      };
      postMessage(answer);
    },
  );
});
