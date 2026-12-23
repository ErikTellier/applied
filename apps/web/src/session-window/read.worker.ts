// The worker that reads a recording for the Session window (docs/specs/session-recorder.md): its files asked,
// read, and told by the report, away from the page's thread, so that an hour's leaves the window (or the board, which
// asks only how many things were slow) free to answer. Everything it calculates is session.*.ts's.
import { readRecording, type Recording } from '@applied/contracts/session-recording';
import { reportOf, type Report } from '@applied/contracts/session-report';

/**
 * Wanted
 *
 * Usage:  what is asked of the worker, one thing for its life: a recording read and told; two sides compared (the
 *         plays of each); or how many things were slow in one.
 */
export type Wanted =
  | { what: 'read'; id: string }
  | { what: 'compare'; before: string[]; after: string[] }
  | { what: 'count'; id: string };

/** What it answers; `failed` in words. */
export type Told =
  | { recording: Recording; report: Report }
  | { compared: Report }
  | { slow: number }
  | { failed: string };

async function fileOf(id: string, name: string): Promise<Response | undefined> {
  const response = await fetch(`/v1/sessions/${encodeURIComponent(id)}/${name}`);

  return response.ok ? response : undefined;
}

async function read(id: string): Promise<Recording> {
  const [session, traces, metrics, frames] = await Promise.all([
    fileOf(id, 'session.json').then((file) => file?.text()),
    fileOf(id, 'traces.jsonl').then((file) => file?.text()),
    fileOf(id, 'metrics.jsonl').then((file) => file?.text()),
    fileOf(id, 'frames.bin').then((file) => file?.arrayBuffer()),
  ]);

  // The server gives no file of a recording it does not have
  if (session === undefined) {
    throw new Error('This recording is no longer there.');
  }

  return readRecording({
    session,
    traces,
    metrics,
    frames: frames && new Uint8Array(frames),
  });
}

async function answer(wanted: Wanted): Promise<Told> {
  if (wanted.what === 'compare') {
    const [before, after] = await Promise.all([
      Promise.all(wanted.before.map(read)),
      Promise.all(wanted.after.map(read)),
    ]);

    return { compared: reportOf(after, before) };
  }

  const recording = await read(wanted.id);
  const report = reportOf([recording]);

  return wanted.what === 'count' ? { slow: report.findings.length } : { recording, report };
}

addEventListener('message', (event: MessageEvent<Wanted>) => {
  void answer(event.data)
    .catch((error: unknown): Told => ({
      failed: error instanceof Error ? error.message : 'The recording could not be read.',
    }))
    .then((told) => {
      // The frames' columns given rather than copied: 26 MB for an hour at 180 Hz
      const columns =
        'recording' in told
          ? Object.values(told.recording.frames).flatMap((column) =>
              typeof column === 'number' ? [] : [column.buffer as ArrayBuffer],
            )
          : [];
      postMessage(told, { transfer: columns });
    });
});
