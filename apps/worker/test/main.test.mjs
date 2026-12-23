// The process's start and end around its host. The telemetry SDK, the host and the exit are
// stand-ins; test/integration/process.integration.mjs runs the real process.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { mock, test } from 'node:test';
import { startTelemetry } from '@offscreen/observability/startup';
import { WorkerHostService } from '../dist/host/worker-host.service.js';
import { settledComposition, unlistened } from './fixtures/composition.mjs';

const silent = { info: () => undefined, error: () => undefined };

/** Starts the Worker on `env`; returns, in order, what it did, and what it printed to stderr. */
async function start({ env = {}, load, telemetry }) {
  const events = [];
  const printed = mock.method(console, 'error', (line) => {
    events.push(line);
  });
  try {
    await new WorkerHostService(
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
      unlistened,
      async () => {
        events.push('host loaded');
        return load();
      },
      (code) => events.push(`exit ${code}`),
    ).startProcess(env);
  } finally {
    printed.mock.restore();
  }
  return events;
}

const secret = () => new Error('secret-canary');
const settled = (parts) => () =>
  settledComposition({ logger: silent, ...parts });
for (const [host, load, end] of [
  ['succeeds', settled({}), ['telemetry shut down']],
  [
    'fails',
    settled({ createRole: () => Promise.reject(secret()) }),
    ['telemetry shut down', 'exit 1'],
  ],
  [
    'throws',
    () => ({
      createWorkerLogger: () => {
        throw secret();
      },
    }),
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
  [
    'unloadable',
    () => Promise.reject(secret()),
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
])
  test(`WRK-22 WRK-23: telemetry is flushed before the exit status: host ${host}`, async () => {
    assert.deepEqual(await start({ load }), [
      'telemetry started',
      'host loaded',
      ...end,
    ]);
  });

test('WRK-63: the process exports the unit, Storyteller attempt and model-call scopes, and no other', async () => {
  let admitSpan;
  await start({
    load: settled({}),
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
        load: () => assert.fail('the host was loaded'),
      }),
      [message, 'exit 1'],
    );
});

test('WRK-33: telemetry starts as the producer game-worker, and the host gets its level and environment', async () => {
  const env = { LOG_LEVEL: 'warn', WORKER_ROLE: 'story-play' };
  let service;
  const received = [];
  await start({
    env,
    telemetry: ({ serviceName }) => {
      service = serviceName;
      return { shutdown: async () => undefined };
    },
    load: () => {
      const composition = settledComposition({
        logger: silent,
        readSettings: (given) => {
          received.push(given);
          return {
            WORKER_SHUTDOWN_GRACE_MS: 1,
            WORKER_SHUTDOWN_CANCEL_MS: 1,
          };
        },
      });
      return {
        ...composition,
        createWorkerLogger: (level) => {
          received.push(level);
          return silent;
        },
      };
    },
  });
  assert.equal(service, 'game-worker');
  assert.deepEqual(received, ['warn', env]);
});
