import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

const entries = [
  [
    'OBS-36',
    '@offscreen/observability',
    ['createLogger', 'createStdoutDestination'],
  ],
  [
    'OBS-37',
    '@offscreen/observability/config',
    ['InvalidTelemetryConfigError', 'readTelemetryConfig'],
  ],
  ['OBS-38', '@offscreen/observability/startup', ['startTelemetry']],
  ['OBS-39', '@offscreen/observability/pool-metrics', ['withPoolMetrics']],
  ['OBS-40', '@offscreen/observability/agent-tracing', ['startAgentTracing']],
];

for (const [id, specifier, names] of entries) {
  test(`${id} ${specifier} exports exactly ${names.join(', ')}`, async () => {
    const api = await import(specifier);
    assert.deepEqual(Object.keys(api).sort(), names);
  });
}
