// The trace findings of another revision, from its tree extracted beside this one. A shallow CI
// checkout fetches it. Part of check-trace.mjs.
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The keys of the findings that `self`, the running check, reports in the tree of `target`. */
export function findingsAt(target, { root, self }) {
  const git = (...a) =>
    execFileSync('git', ['-C', root, ...a], { encoding: 'utf8' });
  try {
    git('rev-parse', '--verify', '-q', `${target}^{commit}`);
  } catch {
    git('fetch', '-q', '--depth=1', 'origin', target.replace(/^origin\//, ''));
  }
  const ref = (() => {
    try {
      return git('rev-parse', '--verify', '-q', `${target}^{commit}`).trim();
    } catch {
      return 'FETCH_HEAD';
    }
  })();
  const tree = mkdtempSync(join(tmpdir(), 'check-trace-'));
  try {
    execSync(`git -C "${root}" archive ${ref} | tar -x -C "${tree}"`);
    const out = execFileSync(process.execPath, [self, tree], {
      encoding: 'utf8',
      env: { ...process.env, TRACE_JSON: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
    return new Set(JSON.parse(out));
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
}
