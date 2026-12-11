import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const MAIN = fileURLToPath(new URL('../dist/src/main.js', import.meta.url));

test('API-59 a failed startup logs one static record and exits nonzero', () => {
  const child = spawnSync(process.execPath, [MAIN], {
    env: { OTEL_SDK_DISABLED: 'true', API_PORT: 'SECRET-CANARY' },
    encoding: 'utf8',
    timeout: 30_000,
  });
  assert.equal(child.status, 1);
  const output = child.stdout + child.stderr;
  assert.ok(!output.includes('SECRET-CANARY'));
  const records = child.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  assert.equal(records.length, 1);
  assert.equal(records[0].msg, 'api startup failed');
  assert.deepEqual(Object.keys(records[0]).sort(), [
    'level',
    'msg',
    'service',
    'time',
  ]);
});
