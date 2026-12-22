import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { hostname } from 'node:os';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const CHILD = fileURLToPath(new URL('../export-child.mjs', import.meta.url));
const UUID =
  /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/g;

/** Runs one application process with these telemetry options; returns what it exported. */
async function exportOnce(options) {
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [CHILD, JSON.stringify(options)],
    { timeout: 20_000, env: { PATH: process.env.PATH } },
  );
  return JSON.parse(stdout);
}

test('OBS-8 OBS-10 enabled export sends logs and runtime metrics, and no spans without traces', async () => {
  const sent = await exportOnce({ deployment: 'development' });
  assert.match(sent.logs, /probe record/);
  assert.match(sent.metrics, /nodejs\.eventloop\.utilization/);
  assert.match(sent.metrics, /v8js\.memory\.heap\.used/);
  assert.equal(sent.traces, '');
  assert.equal(sent.recording, false);
});

test('OBS-9 every signal carries the service name, a new instance id per start and the deployment only', async () => {
  const [first, second] = await Promise.all([
    exportOnce({ deployment: 'development' }),
    exportOnce({}),
  ]);
  const firstIds = new Set(first.metrics.match(UUID));
  const secondIds = new Set(second.metrics.match(UUID));
  assert.equal(firstIds.size, 1);
  assert.equal(secondIds.size, 1);
  assert.notDeepEqual([...firstIds], [...secondIds]);
  for (const body of [first.logs, first.metrics]) {
    assert.match(body, /service\.name[\s\S]*probe-service/);
    assert.match(body, /service\.instance\.id/);
    assert.match(body, /deployment\.environment\.name[\s\S]*development/);
    for (const detected of [
      'host.',
      'process.',
      'os.',
      'container.',
      'telemetry.sdk',
      hostname(),
    ]) {
      assert.equal(body.includes(detected), false, `${detected} is exported`);
    }
  }
  assert.equal(second.metrics.includes('deployment.environment.name'), false);
});
