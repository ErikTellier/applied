// The worker that loads chunks (chunk-load.ts): one request, one answer, the instances
// transferred to the main thread rather than copied.
import { loadChunk, type ChunkAnswer, type ChunkRequest } from './chunk-load.js';

addEventListener('message', (event: MessageEvent<ChunkRequest>) => {
  const { id, url } = event.data;

  loadChunk(url).then(
    (instances) => {
      const answer: ChunkAnswer = { id, instances };
      postMessage(answer, { transfer: [instances] });
    },
    (error: unknown) => {
      const answer: ChunkAnswer = { id, error: String(error) };
      postMessage(answer);
    },
  );
});
