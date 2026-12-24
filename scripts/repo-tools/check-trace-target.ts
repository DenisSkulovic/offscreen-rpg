// The trace findings of another revision, from its tree extracted beside this one. A shallow CI
// checkout fetches it. Part of check-trace.ts.
import { execFileSync, execSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { z } from 'zod';

/** The keys of the findings that `self`, the running check, reports in the tree of `target`. */
export function findingsAt(
  target: string,
  { root, self }: Readonly<{ root: string; self: string }>,
): ReadonlySet<string> {
  const git = (...args: string[]): string =>
    execFileSync('git', ['-C', root, ...args], { encoding: 'utf8' });
  /** The commit the target names, or undefined when this checkout does not have it. */
  const commit = (): string | undefined => {
    try {
      return git('rev-parse', '--verify', '-q', `${target}^{commit}`).trim();
    } catch {
      return undefined;
    }
  };
  let ref = commit();
  if (ref === undefined) {
    git('fetch', '-q', '--depth=1', 'origin', target.replace(/^origin\//, ''));
    ref = commit() ?? 'FETCH_HEAD';
  }
  const tree = mkdtempSync(join(tmpdir(), 'check-trace-'));
  try {
    execSync(`git -C "${root}" archive ${ref} | tar -x -C "${tree}"`);
    const out = execFileSync(process.execPath, [self, tree], {
      encoding: 'utf8',
      env: { ...process.env, TRACE_JSON: '1' },
      maxBuffer: 64 * 1024 * 1024,
    });
    return new Set(z.array(z.string()).parse(JSON.parse(out)));
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
}
