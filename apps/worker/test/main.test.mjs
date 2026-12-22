// The process's start and end around its host. The telemetry SDK, the host and the exit are
// stand-ins; test/integration/process.integration.mjs runs the real process.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { mock, test } from 'node:test';
import { startTelemetry } from '@offscreen/observability/startup';
import { startWorker } from '../dist/start-worker.js';

/** Starts the Worker on `env`; returns, in order, what it did, and what it printed to stderr. */
async function start({ env = {}, loadHost, telemetry }) {
  const events = [];
  const printed = mock.method(console, 'error', (line) => {
    events.push(line);
  });
  try {
    await startWorker(env, (code) => events.push(`exit ${code}`), {
      startTelemetry:
        telemetry ??
        (() => {
          events.push('telemetry started');
          return {
            // Settles only later: an exit that does not await it comes first.
            async shutdown() {
              await setImmediate();
              events.push('telemetry shut down');
            },
          };
        }),
      loadHost: async () => {
        events.push('host loaded');
        return loadHost();
      },
    });
  } finally {
    printed.mock.restore();
  }
  return events;
}

const secret = () => new Error('secret-canary');
for (const [host, loadHost, end] of [
  ['succeeds', () => ({ run: async () => true }), ['telemetry shut down']],
  [
    'fails',
    () => ({ run: async () => false }),
    ['telemetry shut down', 'exit 1'],
  ],
  [
    'throws',
    () => ({ run: () => Promise.reject(secret()) }),
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
  [
    'unloadable',
    () => Promise.reject(secret()),
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
])
  test(`WRK-22 WRK-23: telemetry is flushed before the exit status: host ${host}`, async () => {
    assert.deepEqual(await start({ loadHost }), [
      'telemetry started',
      'host loaded',
      ...end,
    ]);
  });

test('WRK-63: the process exports the unit, Storyteller attempt and model-call scopes, and no other', async () => {
  let admitSpan;
  await start({
    loadHost: () => ({ run: async () => true }),
    telemetry: (options) => {
      ({ admitSpan } = options);
      return { shutdown: async () => undefined };
    },
  });
  assert.deepEqual(
    [
      'offscreen.worker',
      'offscreen.story-play',
      'offscreen.model-execution',
      '@opentelemetry/instrumentation-pg',
      'ai',
    ].filter((name) => admitSpan({ instrumentationScope: { name } })),
    ['offscreen.worker', 'offscreen.story-play', 'offscreen.model-execution'],
  );
});

test('WRK-33: a telemetry setting is refused before the host loads', async () => {
  for (const [env, message] of [
    [
      { OTEL_SDK_DISABLED: 'secret-canary' },
      'Invalid telemetry configuration: OTEL_SDK_DISABLED',
    ],
    [{ OTEL_SDK_DISABLED: 'false' }, 'Worker telemetry could not start'],
  ])
    assert.deepEqual(
      await start({
        env,
        telemetry: startTelemetry,
        loadHost: () => assert.fail('the host was loaded'),
      }),
      [message, 'exit 1'],
    );
});

test('WRK-33: telemetry starts as the producer game-worker, and the host gets its level and environment', async () => {
  const env = { LOG_LEVEL: 'warn', WORKER_ROLE: 'story-play' };
  let service;
  let received;
  await start({
    env,
    telemetry: ({ serviceName }) => {
      service = serviceName;
      return { shutdown: async () => undefined };
    },
    loadHost: () => ({
      run: async (...args) => {
        received = args;
        return true;
      },
    }),
  });
  assert.equal(service, 'game-worker');
  assert.deepEqual(received, ['warn', env]);
});
