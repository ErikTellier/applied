// Releases a version of the app (docs/specs/releases.md): `pnpm release <patch|minor|major>` on
// `main`, clean and in step with GitHub, raises the version in the four places that carry it (the
// root and the desktop app's package.json, the desktop app's tauri.conf.json, the Rust
// workspace's Cargo.toml, and Cargo.lock after it), commits "Release: v<version>", tags it and
// pushes the commit and the tag together. The tag starts the release's workflow on GitHub
// (.github/workflows/release.yml), which builds, signs and publishes the installer; the apps
// installed then update themselves. `--dry-run` says what would be done and changes nothing.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PARTS = ['patch', 'minor', 'major'];

/** The files holding the version, from the root, and how each writes it. */
export const VERSION_FILES = [
  { path: 'package.json', pattern: /^(  "version": ")([^"]+)(")/m },
  { path: 'apps/desktop/package.json', pattern: /^(  "version": ")([^"]+)(")/m },
  { path: 'apps/desktop/src-tauri/tauri.conf.json', pattern: /^(  "version": ")([^"]+)(")/m },
  { path: 'Cargo.toml', pattern: /^(\[workspace\.package\][^[]*?\nversion = ")([^"]+)(")/m },
];

/**
 * nextVersion
 *
 * Args:    version: "major.minor.patch"; part: the one raised
 * Returns: the version after it, the parts after the one raised back to 0
 */
export function nextVersion(version, part) {
  const numbers = version.split('.').map(Number);

  if (numbers.length !== 3 || numbers.some((number) => !Number.isInteger(number) || number < 0)) {
    throw new Error(`"${version}" is not a version (major.minor.patch).`);
  }

  const [major, minor, patch] = numbers;

  switch (part) {
    case 'major':
      return `${String(major + 1)}.0.0`;
    case 'minor':
      return `${String(major)}.${String(minor + 1)}.0`;
    case 'patch':
      return `${String(major)}.${String(minor)}.${String(patch + 1)}`;
    default:
      throw new Error(`Raise a patch, a minor or a major, not "${String(part)}".`);
  }
}

/**
 * writeVersion
 *
 * Args:    text: one of VERSION_FILES' contents; pattern: its version's; version: the new one
 * Returns: the text with the version replaced, and the one it held
 */
export function writeVersion(text, pattern, version) {
  const found = pattern.exec(text);

  if (!found) {
    throw new Error('No version where one is expected.');
  }

  return {
    text: text.replace(pattern, `$1${version}$3`),
    was: found[2],
  };
}

// A git command's output, trimmed
function git(...args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim();
}

function release(part, dryRun) {
  if (!PARTS.includes(part)) {
    throw new Error('Usage: pnpm release <patch|minor|major> [--dry-run]');
  }

  // Only main is released, clean, and as GitHub has it
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');

  if (branch !== 'main') {
    throw new Error(`A release is made from main, and this is ${branch}.`);
  }

  if (git('status', '--porcelain') !== '') {
    throw new Error('Commit or put aside the changes first: a release holds what is committed.');
  }

  git('fetch', 'origin', 'main', '--tags');

  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'origin/main')) {
    throw new Error('main is not as GitHub has it: pull or push first.');
  }

  const files = VERSION_FILES.map((file) => ({
    ...file,
    text: readFileSync(`${ROOT}${file.path}`, 'utf8'),
  }));
  const versions = files.map((file) => writeVersion(file.text, file.pattern, '0.0.0').was);
  const current = versions[0];

  if (versions.some((version) => version !== current)) {
    throw new Error(
      `The versions differ: ${files.map((file, i) => `${file.path} ${versions[i]}`).join(', ')}.`,
    );
  }

  const version = nextVersion(current, part);
  const tag = `v${version}`;

  if (git('tag', '--list', tag) !== '') {
    throw new Error(`The tag ${tag} is already there.`);
  }

  console.log(`release: ${current} → ${version}`);

  if (dryRun) {
    console.log(`release: would write ${String(files.length)} files, commit, tag ${tag} and push`);
    return;
  }

  for (const file of files) {
    writeFileSync(`${ROOT}${file.path}`, writeVersion(file.text, file.pattern, version).text);
  }

  // Cargo.lock follows the workspace's version
  execFileSync('cargo', ['update', '--workspace', '--offline'], { cwd: ROOT, stdio: 'inherit' });
  git('add', 'Cargo.lock', ...files.map((file) => file.path));
  git('commit', '-m', `Release: ${tag}`);
  git('tag', '-a', tag, '-m', `Applied ${version}`);
  execFileSync('git', ['push', '--atomic', 'origin', 'main', tag], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  console.log(`release: ${tag} pushed; GitHub builds and publishes it (Actions › Release)`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    release(process.argv[2], process.argv.includes('--dry-run'));
  } catch (error) {
    console.error(`release: ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  }
}
