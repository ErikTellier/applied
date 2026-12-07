// The worker thread of a preview job (board.preview.job.ts): runs the job it is started with,
// posts its result, then ends.
import { parentPort, workerData } from 'node:worker_threads';
import { runPreviewJob, type PreviewJob } from './board.preview.job.js';

parentPort?.postMessage(runPreviewJob(workerData as PreviewJob));
