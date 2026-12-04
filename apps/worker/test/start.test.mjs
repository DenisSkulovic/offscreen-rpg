import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const main = new URL('../dist/main.js', import.meta.url).pathname;

test('the dormant worker refuses to start, even with legacy role environment', () => {
  const result = spawnSync(process.execPath, [main], {
    encoding: 'utf8',
    timeout: 10_000,
    env: { ...process.env, WORKER_ROLE: 'temporal-probe', TEMPORAL_ADDRESS: 'secret-canary:7233' },
  });
  assert.equal(result.signal, null);
  assert.equal(result.status, 1);
  assert.equal(result.stdout, '');
  assert.equal(result.stderr, 'Worker has no compiled workload.\n');
});
