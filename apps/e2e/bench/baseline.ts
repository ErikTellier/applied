// The benchmark's guard against regressions: every figure a scenario measures is compared with the
// same figure in the baseline (docs/bench/baseline.json, measured on this machine and committed),
// and the scenario fails when it is worse by more than its kind's tolerance, if the baseline was
// measured on this machine at the display's current refresh rate (frame intervals follow it). The spec's thresholds
// say what is acceptable; the baseline says what the engine reached, so a slowdown well within the
// spec still shows. Each run's figures are written to bench-results/latest.json, which
// `pnpm bench:baseline` merges into the baseline once a change is accepted.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cpus, hostname } from 'node:os';
import { fileURLToPath } from 'node:url';

export const BASELINE_FILE = fileURLToPath(
  new URL('../../../docs/bench/baseline.json', import.meta.url),
);
export const LATEST_FILE = fileURLToPath(new URL('../bench-results/latest.json', import.meta.url));

/**
 * MetricKind
 *
 * Usage:  how a figure varies from run to run, hence how far it may move before it counts as a
 * regression: `time` (an opening or a bake, in ms), `frame` (a frame interval, in ms), `share`
 * (of frames dropped, 0 to 1), `bytes` (sent or built, nearly exact), `memory` (a heap, noisy).
 */
export type MetricKind = 'time' | 'frame' | 'share' | 'bytes' | 'memory';

/**
 * Metric
 *
 * Usage:  one figure a scenario measured.
 * Fields: value; kind; frames (for a share: the frames it is out of, one drop more or less being
 * noise on few of them)
 */
export interface Metric {
  value: number;
  kind: MetricKind;
  frames?: number;
}

export type Metrics = Record<string, Metric>;

/**
 * Figures
 *
 * Usage:  the figures of a run or of the baseline: per scenario key, per figure name, its value.
 */
export type Figures = Record<string, Record<string, number>>;

/**
 * BenchFile
 *
 * Usage:  the baseline's file, and the latest run's.
 * Fields: machine (machineId() of where it was measured); refreshHz (the display's refresh rate
 * then): figures from another machine or another rate are not compared; written (ISO time);
 * figures
 */
export interface BenchFile {
  machine: string;
  refreshHz: number;
  written: string;
  figures: Figures;
}

/**
 * Verdict
 *
 * Usage:  one figure compared with the baseline.
 * Fields: name; value; base (the baseline's); limit (the worst value accepted); worse (past the
 * limit); better (by a clear margin: the baseline could be raised)
 */
export interface Verdict {
  name: string;
  value: number;
  base: number;
  limit: number;
  worse: boolean;
  better: boolean;
}

const BYTES_PER_KB = 1024;
const BYTES_PER_MB = 1024 * 1024;

// A figure this much better than its baseline is worth recording as the new one
const BETTER_SHARE = 0.85;

/**
 * machineId
 *
 * Returns: a short hash of this machine's name and processor: the figures depend on the machine,
 * and its name stays out of the repository
 */
export function machineId(): string {
  return createHash('sha256')
    .update(`${hostname()}|${cpus()[0]?.model ?? ''}`)
    .digest('hex')
    .slice(0, 12);
}

/**
 * limitOf
 *
 * Args:    base: the baseline's value; metric: the figure measured now; merge: whether it was before a merge
 * Returns: the worst value accepted for it: a ratio of the baseline plus a floor for what is too
 * small to measure, each kind its own. Before a merge (`merge`) the plays are short and the PC busy
 * with other apps: twice the time, and two more frames of a 180 Hz display, are still let through
 */
export function limitOf(base: number, metric: Metric, merge = false): number {
  if (merge && metric.kind === 'time') {
    return base * 2 + 50;
  }

  if (merge && metric.kind === 'frame') {
    return base + 11.5;
  }

  switch (metric.kind) {
    case 'time':
      return base * 1.25 + 25;
    case 'frame':
      return base + 1.5;
    case 'share':
      // Half a point, and two frames of the run
      return base + 0.005 + 2 / (metric.frames ?? 600);
    case 'bytes':
      return base * 1.05 + BYTES_PER_KB;
    case 'memory':
      return base * 1.25 + BYTES_PER_MB;
  }
}

/**
 * compare
 *
 * Args:    base: the baseline's figures of one scenario (none when it has no baseline yet);
 *          metrics: the figures measured now; merge: as limitOf
 * Returns: a verdict per figure that has a baseline
 */
export function compare(
  base: Record<string, number> | undefined,
  metrics: Metrics,
  merge = false,
): Verdict[] {
  if (base === undefined) {
    return [];
  }

  return Object.entries(metrics).flatMap(([name, metric]) => {
    const was = base[name];

    if (was === undefined) {
      return [];
    }

    const limit = limitOf(was, metric, merge);

    return [
      {
        name,
        value: metric.value,
        base: was,
        limit,
        worse: metric.value > limit,
        // A frame interval cannot beat the display's refresh: never "better"
        better: metric.kind !== 'frame' && metric.value < was * BETTER_SHARE,
      },
    ];
  });
}

/**
 * readBenchFile
 *
 * Args:    file: BASELINE_FILE or LATEST_FILE
 * Returns: its content, or null when there is none
 */
export function readBenchFile(file: string): BenchFile | null {
  if (!existsSync(file)) {
    return null;
  }

  return JSON.parse(readFileSync(file, 'utf8')) as BenchFile;
}

/**
 * comparable
 *
 * Args:    file: a baseline; refreshHz: the display's refresh rate now
 * Returns: whether its figures were measured in the same conditions as this run
 */
export function comparable(file: BenchFile | null, refreshHz: number): boolean {
  return file !== null && file.machine === machineId() && file.refreshHz === refreshHz;
}

/**
 * recordLatest
 *
 * Args:    key: the scenario; metrics: its figures; refreshHz: the display's refresh rate
 * Returns: nothing; written into LATEST_FILE at once (a failed test restarts the worker, so
 * nothing is held in memory). The file is started afresh when it comes from another machine or
 * another refresh rate.
 */
export function recordLatest(key: string, metrics: Metrics, refreshHz: number): void {
  const found = readBenchFile(LATEST_FILE);
  const latest: BenchFile =
    found !== null && comparable(found, refreshHz)
      ? found
      : { machine: machineId(), refreshHz, written: '', figures: {} };

  latest.written = new Date().toISOString();
  latest.figures[key] = Object.fromEntries(
    Object.entries(metrics).map(([name, metric]) => [name, metric.value]),
  );
  mkdirSync(fileURLToPath(new URL('../bench-results/', import.meta.url)), { recursive: true });
  writeFileSync(LATEST_FILE, `${JSON.stringify(latest, null, 2)}\n`);
}
