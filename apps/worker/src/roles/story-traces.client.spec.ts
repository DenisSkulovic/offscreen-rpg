// Specification: when the traces of ended attempts are sent, and what is said when they are not
// (WRK-54). What reaches a tracer that was started, and when it stops, is in
// test/public/story-traces.test.ts.
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import type { startAgentTracing } from '@offscreen/observability/agent-tracing';
import { settings } from '../../test/fixtures/settings.js';
import { StoryTracesClient } from './story-traces.client.js';

const ENDPOINT = 'http://127.0.0.1:9/v1/traces';
const KEY = 'secret-canary';
const given = (over: Parameters<typeof settings>[0] = {}) =>
  settings({
    AGENT_TRACING_ENDPOINT: ENDPOINT,
    AGENT_TRACING_API_KEY: KEY,
    ...over,
  });

/** The traces of a role with these settings, and what they reported. */
function traces(
  config: ReturnType<typeof settings>,
  start?: typeof startAgentTracing,
) {
  const logged: unknown[][] = [];
  const client = new StoryTracesClient(
    config,
    (...report) => logged.push(report),
    start,
  );
  return { client, logged };
}

test('WRK-54: with both settings in development, traces are taken and nothing is said', async () => {
  const { client, logged } = traces(given());
  assert.equal(typeof client.record, 'function');
  assert.deepEqual(logged, []);
  await client.close();
});

test('WRK-54: outside development no tracer is started, whatever is set', () => {
  for (const deployment of [undefined, 'staging', 'production'] as const) {
    const start = vi.fn<typeof startAgentTracing>();
    const config = given({ OFFSCREEN_DEPLOYMENT: deployment });
    const { client, logged } = traces(config, start);
    assert.equal(client.record, undefined);
    assert.equal(start.mock.calls.length, 0);
    assert.deepEqual(logged, []);
  }
});

test.each([
  ['no settings', {}, 'agent_tracing_off'],
  [
    'an endpoint without a key',
    { AGENT_TRACING_ENDPOINT: ENDPOINT },
    'agent_tracing_config_invalid',
  ],
  [
    'a malformed endpoint',
    { AGENT_TRACING_ENDPOINT: 'not a URL', AGENT_TRACING_API_KEY: KEY },
    'agent_tracing_config_invalid',
  ],
])(
  'WRK-54 WRK-112: %s leave tracing off, with one record that says so',
  async (_, over, message) => {
    const { client, logged } = traces(settings(over));
    assert.equal(client.record, undefined);
    assert.deepEqual(logged, [[message]]);
    await client.close();
  },
);

test('WRK-54: a start that throws leaves tracing off with a fixed diagnostic', async () => {
  const { client, logged } = traces(given(), () => {
    throw new Error(KEY);
  });
  assert.equal(client.record, undefined);
  assert.deepEqual(logged, [['agent_tracing_start_failed']]);
  await client.close();
});
