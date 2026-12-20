// `pnpm audit:deps`: the known flaws of the dependencies, before each push (scripts/pre-push.mjs).
// npm's through `pnpm audit`; Rust's through the OSV database (https://osv.dev), asked for the
// crates.io packages of Cargo.lock: their names and versions only, public crates, nothing else.
// A RUSTSEC vulnerability, or an npm advisory of moderate severity or above, fails (exit 1); an
// informational advisory (a crate unmaintained, unsound) and a low npm one are only listed. When
// the registry or OSV cannot be reached, it says so and does not block: a push without network
// stays possible, and the next one checks.
//
// Why: nothing looked at the Rust dependencies, and the bundled SQLite had a published flaw
// (RUSTSEC-2026-0459) in a released app (docs/specs/faster-safer-development.md, item 8).
//
// `--lock <file>` audits another Cargo.lock (for example dev's, from `git show dev:Cargo.lock`);
// `--rust-only` leaves npm out.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

// The source Cargo.lock gives a crate of crates.io: only those are public and known to OSV
const CRATES_IO = 'registry+https://github.com/rust-lang/crates.io-index';

// OSV's API (https://google.github.io/osv.dev/api/): the batch query, then each advisory's detail
const OSV = 'https://api.osv.dev/v1';

// The most queries OSV takes in one batch (its documented limit)
const OSV_BATCH = 1000;

// How long a request may take before the audit says the service is unreachable, in milliseconds
const TIMEOUT_MS = 20_000;

// npm's severities that fail the audit; `low` and `info` are only listed
const BLOCKING_NPM = new Set(['moderate', 'high', 'critical']);

/**
 * cratesOfLock
 *
 * Args:    lock: the text of a Cargo.lock
 * Returns: its crates.io packages, `{ name, version }`, each once, in the file's order; the
 *          workspace's own crates and git or path dependencies are left out
 * Purpose: only public crates are named to OSV, and only those it can know
 */
export function cratesOfLock(lock) {
  const crates = [];
  const seen = new Set();

  for (const block of lock.split(/^\[\[package\]\]\s*$/m).slice(1)) {
    const field = (key) => block.match(new RegExp(`^${key} = "([^"]*)"`, 'm'))?.[1];
    const name = field('name');
    const version = field('version');

    if (name === undefined || version === undefined || field('source') !== CRATES_IO) {
      continue;
    }

    const key = `${name}@${version}`;

    if (!seen.has(key)) {
      seen.add(key);
      crates.push({ name, version });
    }
  }

  return crates;
}

/**
 * osvBatches
 *
 * Args:    crates: `{ name, version }` from cratesOfLock
 * Returns: the bodies of OSV's batch queries, at most OSV_BATCH queries each
 */
export function osvBatches(crates) {
  const batches = [];

  for (let at = 0; at < crates.length; at += OSV_BATCH) {
    batches.push({
      queries: crates.slice(at, at + OSV_BATCH).map(({ name, version }) => ({
        package: { name, ecosystem: 'crates.io' },
        version,
      })),
    });
  }

  return batches;
}

/**
 * hitsOfBatch
 *
 * Args:    crates: the crates the batch asked about, in order; answer: OSV's parsed answer
 * Returns: `{ crate, id }` for each advisory OSV names, the crate it was found on beside it
 */
export function hitsOfBatch(crates, answer) {
  const hits = [];

  for (const [index, result] of (answer.results ?? []).entries()) {
    for (const vuln of result.vulns ?? []) {
      hits.push({ crate: crates[index], id: vuln.id });
    }
  }

  return hits;
}

/**
 * kindOfAdvisory
 *
 * Args:    advisory: an OSV advisory's detail (GET /v1/vulns/<id>)
 * Returns: 'withdrawn', 'informational' (RustSec's unmaintained, unsound, notice) or
 *          'vulnerability'
 * Purpose: an unmaintained crate is listed, a flaw blocks
 */
export function kindOfAdvisory(advisory) {
  if (advisory.withdrawn) {
    return 'withdrawn';
  }

  const informational = (advisory.affected ?? []).some(
    (affected) => affected.database_specific?.informational,
  );

  return informational ? 'informational' : 'vulnerability';
}

/**
 * crateFindings
 *
 * Args:    hits: from hitsOfBatch; advisories: Map of id to its detail
 * Returns: `{ crate, id, kind, summary }` for each advisory, the aliases of one already listed
 *          for the same crate left out (OSV gives a flaw under its RUSTSEC and GHSA ids)
 */
export function crateFindings(hits, advisories) {
  const findings = [];
  const named = new Set();

  for (const { crate, id } of hits) {
    const advisory = advisories.get(id) ?? { id };
    const key = (name) => `${crate.name}@${crate.version} ${name}`;

    if (named.has(key(id))) {
      continue;
    }

    for (const alias of [id, ...(advisory.aliases ?? [])]) {
      named.add(key(alias));
    }

    const kind = kindOfAdvisory(advisory);

    if (kind !== 'withdrawn') {
      findings.push({ crate, id, kind, summary: advisory.summary ?? '' });
    }
  }

  return findings;
}

/**
 * npmFindings
 *
 * Args:    report: the parsed output of `pnpm audit --json`
 * Returns: `{ name, severity, title, url, blocking }` for each advisory
 */
export function npmFindings(report) {
  return Object.values(report.advisories ?? {}).map((advisory) => ({
    name: advisory.module_name,
    severity: advisory.severity,
    title: advisory.title,
    url: advisory.url,
    blocking: BLOCKING_NPM.has(advisory.severity),
  }));
}

/**
 * verdict
 *
 * Args:    rust: crateFindings' list, or a string saying why Rust was not checked;
 *          npm: npmFindings' list, or a string saying why npm was not checked
 * Returns: `{ failed, lines }`: whether the push must stop, and what to print
 */
export function verdict(rust, npm) {
  const lines = [];
  let failed = false;

  if (typeof rust === 'string') {
    lines.push(`audit:deps: Rust not checked, ${rust}`);
  } else {
    for (const { crate, id, kind, summary } of rust) {
      failed ||= kind === 'vulnerability';
      const label = kind === 'vulnerability' ? 'FLAW' : 'note';
      lines.push(`${label} ${crate.name} ${crate.version}: ${id} ${summary}`.trimEnd());
    }
  }

  if (typeof npm === 'string') {
    lines.push(`audit:deps: npm not checked, ${npm}`);
  } else {
    for (const { name, severity, title, url, blocking } of npm) {
      failed ||= blocking;
      lines.push(`${blocking ? 'FLAW' : 'note'} ${name} (${severity}): ${title} ${url}`);
    }
  }

  const rustState = typeof rust === 'string' ? 'not checked' : 'checked';
  const npmState = typeof npm === 'string' ? 'not checked' : 'checked';
  lines.push(
    failed
      ? 'audit:deps: known flaws above; upgrade the dependency before pushing'
      : `audit:deps: no known flaw (Rust ${rustState}, npm ${npmState})`,
  );

  return { failed, lines };
}

// A JSON request to OSV that gives up after TIMEOUT_MS
async function osv(path, body) {
  const response = await fetch(`${OSV}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`OSV answered ${response.status}`);
  }

  return response.json();
}

// The Rust side: the crates of the lock file asked to OSV, then the detail of each advisory found
async function auditRust(lockPath) {
  const crates = cratesOfLock(readFileSync(lockPath, 'utf8'));
  const hits = [];

  try {
    for (const [index, batch] of osvBatches(crates).entries()) {
      const asked = crates.slice(index * OSV_BATCH, (index + 1) * OSV_BATCH);
      hits.push(...hitsOfBatch(asked, await osv('/querybatch', batch)));
    }

    const ids = [...new Set(hits.map((hit) => hit.id))];
    const details = await Promise.all(ids.map((id) => osv(`/vulns/${encodeURIComponent(id)}`)));

    return crateFindings(hits, new Map(details.map((detail) => [detail.id, detail])));
  } catch (cause) {
    return `OSV unreachable (${cause.message})`;
  }
}

// The npm side: `pnpm audit`, whose exit code is not 0 when it finds something, so only its JSON
// is read; no JSON, or an error in it, means the registry could not be asked
function auditNpm() {
  const run = spawnSync('pnpm audit --json', {
    cwd: ROOT,
    encoding: 'utf8',
    shell: true,
    timeout: TIMEOUT_MS * 3,
  });

  try {
    const report = JSON.parse(run.stdout);

    if (report.error) {
      return `the registry answered: ${report.error.summary ?? report.error.code ?? 'an error'}`;
    }

    return npmFindings(report);
  } catch {
    return `the registry unreachable (${(run.stderr || run.stdout || 'no output').trim().split('\n')[0]})`;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const at = process.argv.indexOf('--lock');
  const lockPath = at === -1 ? join(ROOT, 'Cargo.lock') : resolve(process.argv[at + 1]);
  const npm = process.argv.includes('--rust-only') ? 'left out (--rust-only)' : auditNpm();
  const { failed, lines } = verdict(await auditRust(lockPath), npm);

  console.log(lines.join('\n'));
  process.exit(failed ? 1 : 0);
}
