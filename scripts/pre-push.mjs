// The checks a push needs, run on this PC before it leaves (docs/specs/releases.md): GitHub runs
// none, to keep the account's free minutes for the releases. Git's pre-push hook
// (.githooks/pre-push) hands this script the refs pushed, one a line ("<local ref> <local sha>
// <remote ref> <remote sha>"): a push to `main` or `dev` runs `pnpm check:full` (with the e2e
// tests), a push of another branch `pnpm check`, and a push of tags alone or of a branch's
// deletion nothing. Either check is preceded by `pnpm audit:deps`, the dependencies' known flaws
// (it does not block when offline). A check failing stops the push. The checks run on the working tree: changes
// not committed are said, since what is pushed does not hold them.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
// A deletion's local sha: forty zeros
const DELETED = /^0+$/;
// The branches that get every check
const FULL = new Set(['refs/heads/main', 'refs/heads/dev']);

/**
 * checksFor
 *
 * Args:    lines: the refs git hands the hook, one a line
 * Returns: the checks they need: 'full' for main or dev, 'check' for another branch, none for
 *          tags alone or deletions
 */
export function checksFor(lines) {
  let wanted;

  for (const line of lines.split('\n')) {
    const [, localSha = '', remoteRef = ''] = line.trim().split(/\s+/);

    if (remoteRef === '' || DELETED.test(localSha) || !remoteRef.startsWith('refs/heads/')) {
      continue;
    }

    if (FULL.has(remoteRef)) {
      return 'full';
    }

    wanted = 'check';
  }

  return wanted;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const checks = checksFor(readFileSync(0, 'utf8'));

  if (checks === undefined) {
    process.exit(0);
  }

  const changed = execFileSync('git', ['status', '--porcelain'], { cwd: ROOT, encoding: 'utf8' });

  if (changed.trim() !== '') {
    console.warn('pre-push: changes not committed are checked too, but not pushed');
  }

  for (const script of ['audit:deps', checks === 'full' ? 'check:full' : 'check']) {
    console.log(`pre-push: pnpm ${script}`);
    const run = spawnSync(`pnpm ${script}`, { cwd: ROOT, stdio: 'inherit', shell: true });

    if (run.status !== 0) {
      console.error(`pre-push: pnpm ${script} failed; nothing pushed`);
      process.exit(1);
    }
  }
}
