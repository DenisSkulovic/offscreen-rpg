import assert from 'node:assert/strict';
import * as agentTracing from '@offscreen/observability/agent-tracing';
import * as config from '@offscreen/observability/config';
import * as poolMetrics from '@offscreen/observability/pool-metrics';
import * as root from '@offscreen/observability';
import * as startup from '@offscreen/observability/startup';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

const entries = [
  [
    'OBS-36',
    '@offscreen/observability',
    root,
    ['createLogger', 'createStdoutDestination'],
  ],
  [
    'OBS-37',
    '@offscreen/observability/config',
    config,
    ['InvalidTelemetryConfigError', 'readTelemetryConfig'],
  ],
  ['OBS-38', '@offscreen/observability/startup', startup, ['startTelemetry']],
  [
    'OBS-39',
    '@offscreen/observability/pool-metrics',
    poolMetrics,
    ['withPoolMetrics'],
  ],
  [
    'OBS-40',
    '@offscreen/observability/agent-tracing',
    agentTracing,
    ['startAgentTracing'],
  ],
] as const;

for (const [id, specifier, api, names] of entries) {
  test(`${id} ${specifier} exports exactly ${names.join(', ')}`, () => {
    assert.deepEqual(Object.keys(api).sort(), names);
  });
}
