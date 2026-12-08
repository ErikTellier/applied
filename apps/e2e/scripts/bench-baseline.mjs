// `pnpm bench:baseline`: the latest benchmark run (apps/e2e/bench-results/latest.json) becomes the
// baseline (docs/bench/baseline.json) that the next runs are held to (bench/baseline.ts). Only
// the scenarios the run measured are replaced, so a run of a few (`pnpm bench -- -g selection`)
// updates those alone; a run on another machine, or at another refresh rate, starts a new one.
// Run it once a change's
// figures are accepted, and commit the baseline with the change.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const LATEST = fileURLToPath(new URL('../bench-results/latest.json', import.meta.url));
const BASELINE = fileURLToPath(new URL('../../../docs/bench/baseline.json', import.meta.url));

if (!existsSync(LATEST)) {
  process.stderr.write('bench:baseline: no run to keep; run `pnpm bench` (or bench:quick) first\n');
  process.exit(1);
}

const latest = JSON.parse(readFileSync(LATEST, 'utf8'));
const found = existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, 'utf8')) : null;
// Figures taken on another machine, or at another refresh rate, are not merged with these
const same =
  found !== null && found.machine === latest.machine && found.refreshHz === latest.refreshHz;

if (found !== null && !same) {
  process.stdout.write(
    `bench:baseline: measured on another machine or at ${String(found.refreshHz)} Hz before ` +
      `(now ${String(latest.refreshHz)} Hz): started afresh\n`,
  );
}

const baseline = {
  machine: latest.machine,
  refreshHz: latest.refreshHz,
  written: latest.written,
  figures: { ...(same ? found.figures : {}), ...latest.figures },
};
const sorted = Object.fromEntries(
  Object.entries(baseline.figures).sort(([a], [b]) => a.localeCompare(b)),
);

writeFileSync(BASELINE, `${JSON.stringify({ ...baseline, figures: sorted }, null, 2)}\n`);
process.stdout.write(
  `bench:baseline: ${String(Object.keys(latest.figures).length)} scenarios kept, ` +
    `${String(Object.keys(sorted).length)} in docs/bench/baseline.json\n`,
);
