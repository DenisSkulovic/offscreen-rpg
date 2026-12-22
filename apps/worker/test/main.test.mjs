import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { execPath } from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, URL } from 'node:url';

const fixture = new URL('fixtures/fake-startup.mjs', import.meta.url).href;
const main = fileURLToPath(new URL('../dist/main.js', import.meta.url));

for (const [host, status, stderr] of [
  ['succeeds', 0, 'telemetry shut down\n'],
  ['fails', 1, 'telemetry shut down\n'],
  ['throws', 1, 'Worker host could not start\ntelemetry shut down\n'],
  ['unloadable', 1, 'Worker host could not start\ntelemetry shut down\n'],
])
  test(`WRK-22 WRK-23: telemetry is flushed before the exit status: host ${host}`, () => {
    const result = spawnSync(execPath, ['--import', fixture, main], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { FAKE_HOST: host },
    });
    assert.equal(result.signal, null);
    assert.equal(result.status, status);
    assert.equal(result.stdout, '');
    assert.equal(result.stderr, stderr);
  });

test('WRK-63: the process exports the unit, Storyteller attempt and model-call scopes, and no other', () => {
  const result = spawnSync(execPath, ['--import', fixture, main], {
    encoding: 'utf8',
    timeout: 30_000,
    env: {
      FAKE_HOST: 'succeeds',
      PRINT_SCOPES: [
        'offscreen.worker',
        'offscreen.story-play',
        'offscreen.model-execution',
        '@opentelemetry/instrumentation-pg',
        'ai',
      ].join(','),
    },
  });
  assert.equal(
    result.stdout,
    'offscreen.worker,offscreen.story-play,offscreen.model-execution',
  );
});
