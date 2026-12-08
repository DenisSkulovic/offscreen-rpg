import { spawnSync } from 'node:child_process';

/** Returns the short version of the installed Helm 3 or 4, or throws. */
export function assertHelmAvailable({ run = spawnSync } = {}) {
  const result = run('helm', ['version', '--short'], {
    encoding: 'utf8',
    timeout: 5000,
    maxBuffer: 64 * 1024,
  });
  if (result.error || result.status !== 0 || result.signal) {
    throw new Error('helm is not available');
  }
  const version = (result.stdout ?? '').trim().split(/\r?\n/)[0] ?? '';
  if (!/^v[34]\./.test(version)) {
    throw new Error(`unsupported helm version: ${version || 'unknown'}`);
  }
  return version;
}
