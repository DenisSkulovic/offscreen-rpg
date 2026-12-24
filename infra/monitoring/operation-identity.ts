// Who runs an operation, as its records name it: the boot, the process, the checkout and its issue.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { basename } from 'node:path';

export interface GitIdentity {
  readonly head: string;
  readonly branch: string;
}

/** What `read` answers, or nothing when it cannot. */
function attempt<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** A setting of the environment; a blank one counts as absent. */
export function environment(name: string): string | undefined {
  const value = process.env[name]?.trim();
  return value === '' ? undefined : value;
}

export function readBootId(): string {
  const id = attempt(() =>
    readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim(),
  );
  return id !== undefined && /^[0-9a-f-]{8,}$/i.test(id)
    ? id.toLowerCase()
    : 'unknown-boot';
}

/** The start time of this process, field 22 of its stat line, which tells a reused PID apart. */
export function readStartTicks(): string | undefined {
  const stat = attempt(() => readFileSync('/proc/self/stat', 'utf8'));
  // The command name, field 2, may hold spaces and parentheses.
  const ticks = stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  return ticks !== undefined && /^\d+$/.test(ticks) ? ticks : undefined;
}

/** A checkout of this repository under /home by its folder's name; any other path as a hash. */
export function repoRefOf(repoRoot: string) {
  const path = attempt(() => realpathSync(repoRoot));
  if (path === undefined) {
    const name = basename(repoRoot).slice(0, 64) || 'unknown';
    return { kind: 'basename', value: name };
  }
  const name = basename(path);
  return path.startsWith('/home/') && /^offscreen-rpg[-a-z0-9]*$/i.test(name)
    ? { kind: 'basename', value: name.slice(0, 64) }
    : {
        kind: 'hash',
        value: createHash('sha256').update(path).digest('hex').slice(0, 16),
      };
}

/** `<commit>|<refs>` of the checkout's last commit; empty when there is none. */
export function readGitHead(repoRoot: string): string {
  const { status, stdout } = spawnSync(
    'git',
    ['-C', repoRoot, 'log', '-1', '--format=%H|%D'],
    { encoding: 'utf8', timeout: 3_000, maxBuffer: 512 },
  );
  return status === 0 ? stdout : '';
}

export function parseGitHead(text: string): GitIdentity | undefined {
  const [head = '', refs = ''] = (text.trim().split('\n')[0] ?? '').split('|');
  if (!/^[0-9a-f]{7,40}$/i.test(head)) {
    return undefined;
  }
  const branch = /HEAD\s*->\s*([^,]+)/.exec(refs)?.[1] ?? 'HEAD';
  return { head, branch: branch.trim().slice(0, 128) };
}

/** The issue an operation belongs to: named in the environment, or by the branch `change/<id>-…`. */
export function changeIdOf(git: GitIdentity | undefined): string | undefined {
  const named =
    environment('OFFSCREEN_MONITOR_CHANGE_ID') ??
    environment('OFFSCREEN_CHANGE_ID') ??
    '';
  const id = /^[a-z0-9]{2,16}$/i.test(named)
    ? named
    : /^change\/([a-z0-9]+)-/i.exec(git?.branch ?? '')?.[1];
  return id?.toLowerCase();
}
