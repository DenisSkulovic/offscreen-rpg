// The host's life over the real task queue and health surface; telemetry, the Temporal SDK, the
// health listener and the exit are stand-ins. test/integration/process.integration.ts runs the
// real process.
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { onTestFinished, test, vi } from 'vitest';
import type { Server } from 'node:http';
import { startTelemetry } from '@offscreen/observability/startup';
import type { startTelemetry as StartTelemetry } from '@offscreen/observability/startup';
import { status } from '../../test/fixtures/in-memory.js';
import { recordingLogger } from '../../test/fixtures/logger.js';
import { fakeRole } from '../../test/fixtures/role.js';
import { settings } from '../../test/fixtures/settings.js';
import { fakeSdk } from '../../test/fixtures/temporal.js';
import { eventually, settled } from '../../test/fixtures/turns.js';
import { ConfigurationError } from '../config/env.errors.js';
import type { HostSettings } from '../config/env.schema.js';
import { HealthServer, type HealthProbes } from './health.server.js';
import { StopState } from './stop.state.js';
import { UnitObservationService } from './observation/unit-observation.service.js';
import { TaskQueueService } from './queue/task-queue.service.js';
import {
  STORY_PLAY_MESSAGES,
  STORY_PLAY_TRACE_SCOPES,
} from '../roles/story-play-records.rules.js';
import { WorkerHostService } from './worker-host.service.js';
import type {
  HostComposition,
  HostedRole,
  RoleDefinition,
  RoleLog,
  RoleReports,
} from './worker-host.types.js';

type Telemetry = typeof StartTelemetry;

const quietTelemetry: Telemetry = () => ({
  shutdown: () => Promise.resolve(),
});

/** Telemetry whose flush settles only later: an exit that does not await it comes first. */
const slowTelemetry =
  (events: string[]): Telemetry =>
  () => {
    events.push('telemetry started');
    return {
      async shutdown() {
        await setImmediate();
        events.push('telemetry shut down');
      },
    };
  };

interface Scenario {
  readonly env?: Record<string, string | undefined>;
  readonly telemetry?: Telemetry;
  /** Records the telemetry's start and flush among the events, the flush settling late. */
  readonly slowTelemetry?: boolean;
  /** The event the loading of the host records. */
  readonly loadedAs?: string;
  /** What happens while the host loads. */
  readonly loading?: () => void;
  readonly load?: () => Promise<HostComposition>;
  /** What composing the role does. */
  readonly compose?: (
    log: RoleLog,
    logger: RoleReports['logger'],
  ) => void | Promise<void>;
  /** What the role gives the host, where it is not Story Play's. */
  readonly gives?: Partial<RoleDefinition>;
  readonly hostSettings?: HostSettings;
  /** The roles of the process, where they are not the one Story Play. */
  readonly roles?: readonly RoleDefinition[];
  /** How the role starts; unset, it waits for `release`. */
  readonly start?: () => Promise<void>;
  readonly ready?: () => Promise<void>;
  readonly close?: () => Promise<void>;
  readonly listen?: () => Promise<never>;
}

/** A host over a fake SDK and role, everything they do recorded in order. */
function host(scenario: Scenario = {}) {
  const events: string[] = [];
  const sdk = fakeSdk(events);
  const log = recordingLogger();
  const exits: number[] = [];
  const config = settings();
  const loaded: unknown[] = [];
  // The health surface: its own server, answered in memory while it is open.
  let health: Server | undefined;
  let listening: unknown[] = [];
  const probe = async (path: string) =>
    health === undefined ? 'refused' : status(health, path);
  let release: () => void = () => undefined;
  const started = new Promise<void>((resolve) => {
    release = resolve;
  });
  const role = (logger: RoleReports['logger']): HostedRole => ({
    openSource: async () => {
      const queue = new TaskQueueService(
        sdk.client,
        new UnitObservationService(logger),
        config,
        'story-play',
      );
      await queue.open({
        activities: {},
        dataConverter: { payloadConverterPath: '/converter' },
        workflowsPath: '/workflows',
      });
      return queue;
    },
    start: async () => {
      await (scenario.start ? scenario.start() : started);
      events.push('role started');
    },
    checkReady: scenario.ready ?? (() => undefined),
    close: async () => {
      events.push(`role closed, health ${String(await probe('/livez'))}`);
      await scenario.close?.();
    },
  });
  const composition: HostComposition = {
    createWorkerLogger: (level) => {
      loaded.push(level);
      return log.logger;
    },
    readSettings: (env) => {
      loaded.push(env);
      const given: RoleDefinition = {
        name: 'story-play',
        drainMs: config.WORKER_SHUTDOWN_GRACE_MS,
        messages: STORY_PLAY_MESSAGES,
        traceScopes: STORY_PLAY_TRACE_SCOPES,
        sourcePart: 'temporal worker',
        compose: async (reports) => {
          await scenario.compose?.(reports.log, reports.logger);
          return role(reports.logger);
        },
        ...scenario.gives,
      };
      return {
        host: scenario.hostSettings ?? config,
        roles: scenario.roles ?? [given],
      };
    },
  };
  const service = new WorkerHostService(
    scenario.slowTelemetry
      ? slowTelemetry(events)
      : (scenario.telemetry ?? quietTelemetry),
    {
      listen:
        scenario.listen ??
        ((probes: HealthProbes, address, port, readyTimeoutMs) => {
          listening = [address, port, readyTimeoutMs];
          const server = new HealthServer().createServer(
            probes,
            readyTimeoutMs,
          );
          health = server;
          server.close = () => {
            health = undefined;
            return server;
          };
          return Promise.resolve(server);
        }),
    },
    () => {
      if (scenario.loadedAs !== undefined) {
        events.push(scenario.loadedAs);
      }
      scenario.loading?.();
      return scenario.load?.() ?? Promise.resolve(composition);
    },
    (code) => {
      exits.push(code);
      events.push(`exit ${String(code)}`);
    },
  );
  // As the entry does: a signal asks this stop.
  const stop = new StopState();
  const run = () => service.startProcess(scenario.env ?? {}, stop);
  return {
    sdk,
    events,
    exits,
    log,
    loaded,
    config,
    composition,
    release,
    probe,
    run,
    listening: () => listening,
    signal: () => void stop.request(),
  };
}

/** Starts a host and waits until it is ready. */
async function ready(scenario: Scenario = {}) {
  const h = host(scenario);
  const running = h.run();
  h.release();
  await eventually(async () => (await h.probe('/readyz')) === 200);
  return { ...h, running };
}

/** What the host printed, outside its records. */
function printed(events?: string[]) {
  const stderr: unknown[][] = [];
  vi.spyOn(console, 'error').mockImplementation((...line: unknown[]) => {
    stderr.push(line);
    events?.push(line.join(' '));
  });
  return stderr;
}

const levelsAndMessages = (records: Readonly<Record<string, unknown>>[]) =>
  records.map(({ level, msg }) => [level, msg]);

test('WRK-16 WRK-17 WRK-28: started and ready only once the role has started and the source runs', async () => {
  const h = host();
  const running = h.run();
  await eventually(async () => (await h.probe('/livez')) === 200);
  assert.deepEqual(h.listening(), ['127.0.0.2', 8082, 1000]);
  assert.equal(await h.probe('/startupz'), 503);
  assert.equal(await h.probe('/readyz'), 503);
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 200);
  h.signal();
  await running;
});

test('WRK-17: readiness is false while the source is not running, liveness stays', async () => {
  const h = await ready();
  h.sdk.setState('DRAINING');
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  h.sdk.setState('RUNNING');
  h.signal();
  await h.running;
});

test('WRK-30: a readiness check that fails answers 503', async () => {
  const h = host({
    ready: () => Promise.reject(new Error('database down')),
  });
  const running = h.run();
  h.release();
  await eventually(async () => (await h.probe('/startupz')) === 200);
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  h.signal();
  await running;
});

test('WRK-14: readiness is false while the Temporal frontend is not serving', async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => 5_000);
  let checks = 0;
  const h = await ready({
    ready: () => {
      checks += 1;
      return Promise.resolve();
    },
  });
  assert.ok(h.sdk.deadlines.length > 0);
  assert.ok(h.sdk.deadlines.every((ms) => ms === 1000));
  h.sdk.setServing(false);
  const before = checks;
  assert.equal(await h.probe('/readyz'), 503);
  // The role's own check is not asked while the frontend does not serve.
  assert.equal(checks, before);
  assert.equal(await h.probe('/livez'), 200);
  h.sdk.setServing(true);
  assert.equal(await h.probe('/readyz'), 200);
  h.signal();
  await h.running;
});

test('WRK-22: when the source stops, health, then the role, then the connection close', async () => {
  const h = await ready();
  h.signal();
  await h.running;
  assert.deepEqual(h.events, [
    'role started',
    'shutdown requested',
    'role closed, health refused',
    'connection closed',
    'exit 0',
  ]);
});

test('WRK-40: the drain is timed from the signal until the source and its resources stopped', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const drains: number[] = [];
  vi.spyOn(TaskQueueService.prototype, 'recordDrain').mockImplementation(
    (ms: number) => {
      drains.push(ms);
    },
  );
  const h = await ready({
    close: () => {
      now += 20;
      return Promise.resolve();
    },
  });
  h.sdk.onShutdown(() => undefined);
  h.signal();
  now += 30;
  h.sdk.end();
  await h.running;
  assert.deepEqual(drains, [50]);
});

test('WRK-23 WRK-25 WRK-28: a failed source stays live while it ends, and fails the host after cleanup', async () => {
  const h = await ready();
  h.sdk.setState('FAILED');
  assert.equal(await h.probe('/livez'), 200);
  assert.equal(await h.probe('/readyz'), 503);
  h.sdk.fail();
  await h.running;
  assert.deepEqual(h.events.slice(1), [
    'role closed, health refused',
    'connection closed',
    'exit 1',
  ]);
});

test('WRK-23: a failed cleanup fails the host', async () => {
  const h = await ready({
    close: () => Promise.reject(new Error('close failed')),
  });
  h.signal();
  await h.running;
  assert.deepEqual(h.exits, [1]);
});

test('WRK-25: a source that stops without a shutdown having begun fails the host', async () => {
  const h = await ready();
  h.sdk.end();
  await h.running;
  assert.deepEqual(h.events.slice(1), [
    'role closed, health refused',
    'connection closed',
    'exit 1',
  ]);
});

test('WRK-19: a shutdown signal makes the host unready at once and asks the source to drain', async () => {
  const h = await ready();
  h.sdk.onShutdown(() => undefined);
  h.signal();
  assert.equal(await h.probe('/readyz'), 503);
  // Still unready while the source itself has not yet left its running state.
  h.sdk.setState('RUNNING');
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  assert.deepEqual(h.events, ['role started', 'shutdown requested']);
  h.sdk.end();
  await h.running;
  assert.deepEqual(h.exits, [0]);
});

test('WRK-19: a second signal does not ask the source again, also during cleanup', async () => {
  let release: () => void = () => undefined;
  const closing = new Promise<void>((resolve) => {
    release = resolve;
  });
  const h = await ready({ close: () => closing });
  h.sdk.onShutdown(() => undefined);
  h.signal();
  h.signal();
  h.sdk.setState('RUNNING');
  h.signal();
  h.sdk.end();
  await eventually(() => h.events.includes('role closed, health refused'));
  h.signal();
  release();
  await h.running;
  assert.deepEqual(h.events, [
    'role started',
    'shutdown requested',
    'role closed, health refused',
    'connection closed',
    'exit 0',
  ]);
});

test('WRK-21 WRK-23: the source is stopped a bounded time after the drain deadline, and the host fails', async () => {
  const h = await ready();
  h.sdk.onShutdown(() => undefined);
  h.signal();
  h.sdk.fail('GracefulShutdownPeriodExpiredError');
  await h.running;
  assert.deepEqual(h.events.slice(-3), [
    'role closed, health refused',
    'connection closed',
    'exit 1',
  ]);
});

test('WRK-19 WRK-23: a signal while the role is starting runs no Worker, and ends with exit status zero', async () => {
  const h = host();
  const running = h.run();
  await eventually(async () => (await h.probe('/livez')) === 200);
  h.signal();
  h.release();
  await running;
  assert.deepEqual(h.events, [
    'role started',
    'role closed, health refused',
    'exit 0',
  ]);
});

test('WRK-21 WRK-23: a stop that outlives its bound fails the host without waiting on held resources', async () => {
  const h = await ready();
  h.sdk.onShutdown(() => undefined);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  h.signal();
  vi.advanceTimersByTime(1234 + 100 - 1);
  assert.equal(await settled(h.running), false);
  vi.advanceTimersByTime(1);
  assert.equal(await settled(h.running), true);
  await h.running;
  assert.deepEqual(h.events, ['role started', 'shutdown requested', 'exit 1']);
  assert.equal(await h.probe('/livez'), 'refused');
});

test('WRK-21 WRK-23: a signal while the role is still starting is bounded too', async () => {
  const h = host();
  const running = h.run();
  await eventually(async () => (await h.probe('/livez')) === 200);
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  h.signal();
  vi.advanceTimersByTime(1234 + 100 - 1);
  assert.equal(await settled(running), false);
  vi.advanceTimersByTime(1);
  assert.equal(await settled(running), true);
  await running;
  assert.deepEqual(h.events, ['exit 1']);
});

test('WRK-16 WRK-23: a role that fails to start is closed and fails the host without polling', async () => {
  printed();
  const h = host({ start: () => Promise.reject(new Error('secret-start')) });
  await h.run();
  assert.deepEqual(h.events, ['role closed, health refused', 'exit 1']);
  assert.doesNotMatch(h.log.lines.join(''), /secret-/);
});

test('WRK-23: a health surface that cannot listen fails the host and closes the role', async () => {
  const h = host({ listen: () => Promise.reject(new Error('EADDRINUSE')) });
  await h.run();
  assert.deepEqual(h.events, ['role closed, health refused', 'exit 1']);
});

test('WRK-34 WRK-35 WRK-36: a settled role records fixed text and succeeds', async () => {
  const stderr = printed();
  const h = await ready({
    compose: (log) => {
      log('secret-message', new Error('secret-error'));
    },
  });
  h.signal();
  await h.running;
  assert.deepEqual(levelsAndMessages(h.log.records()), [
    ['info', 'worker starting'],
    ['error', 'worker diagnostic'],
    ['info', 'worker stopped'],
  ]);
  assert.deepEqual(
    h.log.records().map((record) => Object.keys(record).sort()),
    [
      ['level', 'msg', 'service', 'time'],
      ['level', 'msg', 'role', 'service', 'time'],
      ['level', 'msg', 'service', 'time'],
    ],
  );
  assert.equal(h.log.records()[1]?.role, 'story-play');
  assert.deepEqual(h.exits, [0]);
  assert.deepEqual(stderr, []);
});

/** Composes a role that throws, so the host settles at once. */
const failing = (error: Error) => ({
  compose: () => {
    throw error;
  },
});

test('WRK-34 WRK-35: a failed role reports failure without anything from its error', async () => {
  const stderr = printed();
  const h = host(
    failing(
      Object.assign(new Error('secret-message'), {
        name: 'secret-name',
        stack: 'secret-stack',
        detail: 'secret-property',
      }),
    ),
  );
  await h.run();
  assert.deepEqual(levelsAndMessages(h.log.records()), [
    ['info', 'worker starting'],
    ['error', 'worker failed'],
  ]);
  assert.deepEqual(h.exits, [1]);
  assert.deepEqual(stderr, []);
  assert.doesNotMatch(h.log.lines.join(''), /secret-/);
});

/** What the record of a failed run says beside its fixed text. */
function causeOf(h: ReturnType<typeof host>) {
  const record = h.log.records().find(({ msg }) => msg === 'worker failed');
  assert.ok(record);
  const { failed, code } = record;
  return { failed, code };
}

test('WRK-2 WRK-35 WRK-79: a configuration refusal is printed locally, and the record says only that settings were refused', async () => {
  const stderr = printed();
  const h = host(
    failing(
      new ConfigurationError('Invalid Worker configuration: WORKER_ROLES'),
    ),
  );
  await h.run();
  assert.deepEqual(stderr, [['Invalid Worker configuration: WORKER_ROLES']]);
  assert.deepEqual(causeOf(h), {
    failed: 'settings',
    code: undefined,
  });
  assert.doesNotMatch(h.log.lines.join(''), /WORKER_ROLES/);
});

test.each([
  ['EADDRINUSE', 'EADDRINUSE'],
  ['secret-code', undefined],
])(
  'WRK-79: a health port that cannot be opened is named, and of the code %s is kept %s',
  async (code, kept) => {
    const h = host({
      listen: () =>
        Promise.reject(Object.assign(new Error('secret-text'), { code })),
    });
    await h.run();
    assert.deepEqual(causeOf(h), {
      failed: 'health port',
      code: kept,
    });
    assert.doesNotMatch(h.log.lines.join(''), /secret-/);
  },
);

test('WRK-79: a Temporal Worker that cannot be created and a role that cannot start are named', async () => {
  const queue = host();
  vi.spyOn(queue.sdk.client, 'connect').mockRejectedValue(
    new Error('secret-text'),
  );
  await queue.run();
  assert.equal(causeOf(queue).failed, 'temporal worker');

  const role = host({
    start: () =>
      // As Temporal's client reports a refused call: its status is on the cause.
      Promise.reject(
        new Error('secret-text', {
          cause: Object.assign(new Error('secret-cause'), { code: 7 }),
        }),
      ),
  });
  await role.run();
  assert.deepEqual(causeOf(role), {
    failed: 'role start',
    code: 'PERMISSION_DENIED',
  });
});

test('WRK-79: a role that cannot be composed is named', async () => {
  const h = host(failing(new Error('secret-text')));
  await h.run();
  assert.deepEqual(causeOf(h), { failed: 'role', code: undefined });
});

test('WRK-25 WRK-79: a source that fails after the start is not named as a failed start', async () => {
  const h = await ready();
  h.sdk.fail();
  await h.running;
  assert.deepEqual(causeOf(h), {
    failed: undefined,
    code: undefined,
  });
});

test('WRK-36 WRK-89: declared role messages keep their text and others become worker diagnostic', async () => {
  printed();
  const known = [
    'database connection error',
    'redis commands connection unreachable',
    'redis commands connection rejected',
    'redis commands connection silent',
    'redis commands connection lost',
    'redis commands connection restored',
    'redis previews connection unreachable',
    'redis previews connection rejected',
    'redis previews connection silent',
    'redis previews connection lost',
    'redis previews connection restored',
    'agent_tracing_off',
    'agent_tracing_config_invalid',
    'agent_tracing_span_rejected',
    'agent_tracing_shutdown_failed',
    'agent_tracing_start_failed',
  ];
  const h = host({
    compose: (log) => {
      for (const message of known) {
        log(message, new Error('secret-error'));
      }
      log('redis error: secret-suffix');
      throw new Error('stop here');
    },
  });
  await h.run();
  assert.deepEqual(levelsAndMessages(h.log.records().slice(1, -1)), [
    ...known.map((message) => [
      message.endsWith(' restored') || message === 'agent_tracing_off'
        ? 'info'
        : 'error',
      message,
    ]),
    ['error', 'worker diagnostic'],
  ]);
  assert.doesNotMatch(h.log.lines.join(''), /secret-/);
});

test('WRK-90: the role is given the logger of the process', async () => {
  printed();
  const h = host({
    compose: (_log, logger) => {
      logger.warn({ attemptId: 'a-1' }, 'from the role');
      throw new Error('stop here');
    },
  });
  await h.run();
  assert.deepEqual(levelsAndMessages(h.log.records().slice(1, -1)), [
    ['warn', 'from the role'],
  ]);
});

const secret = () => new Error('secret-canary');

/** The process's start and end around each way the host can go. */
for (const [outcome, scenario, end] of [
  ['succeeds', {}, ['telemetry shut down', 'exit 0']],
  ['fails', failing(secret()), ['telemetry shut down', 'exit 1']],
  [
    'throws',
    {
      load: () =>
        Promise.resolve({
          ...host().composition,
          createWorkerLogger: () => {
            throw secret();
          },
        }),
    },
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
  [
    'unloadable',
    { load: () => Promise.reject(secret()) },
    ['Worker host could not start', 'telemetry shut down', 'exit 1'],
  ],
] as const) {
  test(`WRK-22 WRK-23: telemetry is flushed before the exit status: host ${outcome}`, async () => {
    const h = host({
      ...scenario,
      slowTelemetry: true,
      loadedAs: 'host loaded',
    });
    printed(h.events);
    const running = h.run();
    h.release();
    if (outcome === 'succeeds') {
      await eventually(async () => (await h.probe('/readyz')) === 200);
      h.signal();
      await running;
      assert.deepEqual(h.events, [
        'telemetry started',
        'host loaded',
        'role started',
        'shutdown requested',
        'role closed, health refused',
        'connection closed',
        ...end,
      ]);
    } else {
      await running;
      assert.deepEqual(
        h.events.filter((event) => !/^(role|connection|shutdown) /.test(event)),
        ['telemetry started', 'host loaded', ...end],
      );
    }
    assert.doesNotMatch(h.events.join(' '), /secret-/);
  });
}

test('WRK-33: a telemetry setting is refused before the host loads', async () => {
  const stderr = printed();
  for (const [env, message] of [
    [
      { OTEL_SDK_DISABLED: 'secret-canary' },
      'Invalid telemetry configuration: OTEL_SDK_DISABLED',
    ],
    [{ OTEL_SDK_DISABLED: 'false' }, 'Worker telemetry could not start'],
  ] as const) {
    stderr.length = 0;
    const h = host({
      env,
      telemetry: startTelemetry,
      load: () => assert.fail('the host was loaded'),
    });
    await h.run();
    assert.deepEqual(stderr, [[message]]);
    assert.deepEqual(h.exits, [1]);
  }
});

test('WRK-33: telemetry starts as the producer game-worker, and the host gets its level and environment', async () => {
  const env = { LOG_LEVEL: 'warn', WORKER_ROLES: 'story-play' };
  const started: Parameters<Telemetry>[0][] = [];
  const telemetry: Telemetry = (options) => {
    started.push(options);
    return { shutdown: () => Promise.resolve() };
  };
  const h = await ready({ env, telemetry });
  h.signal();
  await h.running;
  assert.equal(started.length, 1);
  const [options] = started;
  assert.equal(options?.serviceName, 'game-worker');
  assert.equal(options.traces, true);
  assert.equal(options.enabled, false);
  assert.deepEqual(h.loaded, ['warn', env]);
});

test('WRK-33 WRK-41: the telemetry settings reach the SDK, and no deployment decides whether queries are recorded', async () => {
  for (const deployment of ['development', 'production']) {
    const started: Parameters<Telemetry>[0][] = [];
    const h = host({
      ...failing(new Error('stop here')),
      env: {
        OTEL_SDK_DISABLED: 'false',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318',
        DEPLOYMENT_ENVIRONMENT: deployment,
      },
      telemetry: (options) => {
        started.push(options);
        return { shutdown: () => Promise.resolve() };
      },
    });
    await h.run();
    const [options] = started;
    assert.equal(options?.enabled, true);
    assert.equal(options.endpoint, 'http://127.0.0.1:4318');
    assert.equal(options.deployment, deployment);
    assert.equal('postgres' in options, false);
  }
});

test('WRK-63 WRK-78: the process exports the unit, Storyteller attempt and model-call scopes, and no other', async () => {
  printed();
  let admitSpan: Parameters<Telemetry>[0]['admitSpan'];
  const h = host({
    ...failing(new Error('stop here')),
    telemetry: (options) => {
      ({ admitSpan } = options);
      return { shutdown: () => Promise.resolve() };
    },
  });
  await h.run();
  assert.ok(admitSpan);
  const admit = admitSpan;
  assert.deepEqual(
    [
      'offscreen.worker',
      'offscreen.story-play',
      'offscreen.model-execution',
      '@opentelemetry/instrumentation-pg',
      'ai',
    ].filter((name) => {
      const span: unknown = { instrumentationScope: { name } };
      return Reflect.apply(admit, undefined, [span]) === true;
    }),
    ['offscreen.worker', 'offscreen.story-play', 'offscreen.model-execution'],
  );
});

/** A host that a signal reaches at this point of its start, run until it ends or starts its role. */
async function signalled(at: 'loading' | 'composing' | 'opening') {
  const composed: string[] = [];
  const signal = () => {
    h.signal();
  };
  const h: ReturnType<typeof host> = host({
    ...(at === 'loading' && { loading: signal }),
    compose: () => {
      composed.push('role');
      if (at === 'composing') {
        signal();
      }
    },
  });
  if (at === 'opening') {
    const create = h.sdk.client.createWorker.bind(h.sdk.client);
    vi.spyOn(h.sdk.client, 'createWorker').mockImplementation((options) => {
      signal();
      return create(options);
    });
  }
  h.release();
  const running = h.run();
  // A host that did not hear the signal serves until it gets another.
  onTestFinished(async () => {
    signal();
    await running;
  });
  await eventually(
    () => h.exits.length > 0 || h.events.includes('role started'),
  );
  return { ...h, composed };
}

for (const [at, composed, events] of [
  ['loading', [], ['exit 0']],
  ['composing', ['role'], ['role closed, health refused', 'exit 0']],
  ['opening', ['role'], ['role closed, health refused', 'exit 0']],
] as const) {
  test(`WRK-76: a signal that comes while the host is ${at} ends the start with exit status zero, and no unit is taken`, async () => {
    const h = await signalled(at);
    assert.deepEqual(h.events, events);
    assert.deepEqual(h.composed, composed);
    assert.deepEqual(levelsAndMessages(h.log.records()), [
      ['info', 'worker starting'],
      ['info', 'worker stopped'],
    ]);
  });
}

/** A close that hangs until the case ends. */
function hanging() {
  let release: () => void = () => undefined;
  const closing = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { close: () => closing, release };
}

for (const held of ['role', 'connection'] as const) {
  test(`WRK-77: a ${held} that does not close is given up after the cleanup limit, and the process sends its telemetry and exits nonzero`, async () => {
    const { close, release } = hanging();
    if (held === 'connection') {
      vi.spyOn(TaskQueueService.prototype, 'close').mockImplementation(close);
    }
    const h = await ready({
      ...(held === 'role' && { close }),
      slowTelemetry: true,
    });
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    onTestFinished(async () => {
      release();
      await h.running;
      vi.useRealTimers();
    });
    h.signal();
    assert.equal(await settled(h.running), false);
    vi.advanceTimersByTime(700 - 1);
    assert.equal(await settled(h.running), false);
    vi.advanceTimersByTime(1);
    await eventually(() => h.exits.length > 0);
    assert.deepEqual(h.events.slice(-2), ['telemetry shut down', 'exit 1']);
    assert.deepEqual(levelsAndMessages(h.log.records()).at(-1), [
      'error',
      'worker failed',
    ]);
  });
}

test('WRK-76 WRK-77: a cleanup that hangs after a start that a signal ended is given up, and the process exits nonzero', async () => {
  const { close, release } = hanging();
  const h: ReturnType<typeof host> = host({
    compose: () => {
      h.signal();
    },
    close,
    slowTelemetry: true,
  });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const running = h.run();
  onTestFinished(async () => {
    release();
    await running;
    vi.useRealTimers();
  });
  await eventually(() => h.events.includes('role closed, health refused'));
  vi.advanceTimersByTime(700 - 1);
  assert.equal(await settled(running), false);
  vi.advanceTimersByTime(1);
  await eventually(() => h.exits.length > 0);
  assert.deepEqual(h.events.slice(-2), ['telemetry shut down', 'exit 1']);
});

test.todo(
  'WRK-80: an error that nobody handles is one fixed record without its text, and ends the process',
);

test('WRK-86: the messages written as they are and the scopes exported are those the role gives', async () => {
  printed();
  let admitSpan: Parameters<Telemetry>[0]['admitSpan'];
  const h = host({
    gives: {
      messages: new Map([['invented role message', 'info']]),
      traceScopes: ['invented.role'],
    },
    compose: (log) => {
      log('invented role message');
      log('database connection error');
      throw new Error('stop here');
    },
    telemetry: (options) => {
      ({ admitSpan } = options);
      return { shutdown: () => Promise.resolve() };
    },
  });
  await h.run();
  assert.deepEqual(levelsAndMessages(h.log.records().slice(1, -1)), [
    ['info', 'invented role message'],
    ['error', 'worker diagnostic'],
  ]);
  assert.ok(admitSpan);
  const admit = admitSpan;
  assert.deepEqual(
    ['offscreen.worker', 'invented.role', 'offscreen.story-play'].filter(
      (name) => {
        const span: unknown = { instrumentationScope: { name } };
        return Reflect.apply(admit, undefined, [span]) === true;
      },
    ),
    ['offscreen.worker', 'invented.role'],
  );
});

test('WRK-86: a role whose source and drain deadline are its own is hosted like any other', async () => {
  const events: string[] = [];
  let state = 'INITIALIZED';
  let drained: () => void = () => undefined;
  const source = {
    takeUnits: () => {
      state = 'RUNNING';
      return new Promise<void>((resolve) => {
        drained = resolve;
      });
    },
    shutdown: () => {
      state = 'STOPPED';
      drained();
    },
    state: () => state,
    isServing: () => Promise.resolve(true),
    recordDrain: () => events.push('drain recorded'),
    close: () => {
      events.push('source closed');
      return Promise.resolve();
    },
  };
  // The host's settings alone: nothing of a role, of a task queue or of a story.
  const hostSettings = {
    WORKER_SHUTDOWN_CANCEL_MS: 100,
    WORKER_SHUTDOWN_CLEANUP_MS: 700,
    HEALTH_HOST: '127.0.0.2',
    HEALTH_PORT: 8082,
    HEALTH_READY_TIMEOUT_MS: 1000,
  };
  const h = await ready({
    hostSettings,
    gives: {
      drainMs: 50,
      compose: () =>
        Promise.resolve({
          openSource: () => Promise.resolve(source),
          start: () => Promise.resolve(),
          checkReady: () => undefined,
          close: () => Promise.resolve(),
        }),
    },
  });
  assert.deepEqual(h.listening(), ['127.0.0.2', 8082, 1000]);
  h.signal();
  await h.running;
  assert.deepEqual(events, ['source closed', 'drain recorded']);
  assert.deepEqual(h.exits, [0]);
});

/** A host of two roles of the case's own, ready. */
async function readyWithTwo(
  events: string[],
  given: { first?: number; second?: number } = {},
) {
  const first = fakeRole('first', events, { drainMs: given.first });
  const second = fakeRole('second', events, { drainMs: given.second });
  const h = await ready({ roles: [first.definition, second.definition] });
  return { ...h, first, second };
}

test('WRK-14 WRK-16 WRK-100: ready only while every role is, and a role whose dependency is down stops no other', async () => {
  const events: string[] = [];
  const h = await readyWithTwo(events);
  h.second.setReady(false);
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await h.probe('/livez'), 200);
  assert.deepEqual(events, []);
  h.second.setReady(true);
  assert.equal(await h.probe('/readyz'), 200);
  h.signal();
  h.first.drained();
  h.second.drained();
  await h.running;
});

test('WRK-101 WRK-22 WRK-40: on a signal every source is asked at once, and the process waits for all of them', async () => {
  const events: string[] = [];
  const h = await readyWithTwo(events);
  h.signal();
  assert.deepEqual(events, [
    'first shutdown requested',
    'second shutdown requested',
  ]);
  h.first.drained();
  assert.equal(await settled(h.running), false);
  h.second.drained();
  await h.running;
  assert.deepEqual(h.exits, [0]);
  for (const role of ['first', 'second']) {
    assert.deepEqual(
      events.filter((event) => event.startsWith(role)),
      [
        'shutdown requested',
        'role closed',
        'source closed',
        'drain recorded',
      ].map((event) => `${role} ${event}`),
    );
  }
});

test('WRK-101 WRK-21: the stop is bounded by the longest drain deadline of the roles and the cancellation time', async () => {
  const events: string[] = [];
  const h = await readyWithTwo(events, { first: 50, second: 200 });
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  h.signal();
  vi.advanceTimersByTime(200 + 100 - 1);
  assert.equal(await settled(h.running), false);
  vi.advanceTimersByTime(1);
  await eventually(() => h.exits.length > 0);
  assert.deepEqual(h.exits, [1]);
});

test('WRK-25 WRK-28: a source that fails for good is named, the other drains while the process stays live, and it exits nonzero', async () => {
  const events: string[] = [];
  const h = await readyWithTwo(events);
  h.first.fail();
  await eventually(() => events.includes('second shutdown requested'));
  assert.equal(await h.probe('/livez'), 200);
  assert.equal(await h.probe('/readyz'), 503);
  assert.equal(await settled(h.running), false);
  h.second.drained();
  await h.running;
  assert.deepEqual(h.exits, [1]);
  assert.deepEqual(
    h.log.records().map(({ level, msg, role }) => [level, msg, role]),
    [
      ['info', 'worker starting', undefined],
      ['error', 'work source failed', 'first'],
      ['error', 'worker failed', undefined],
    ],
  );
  assert.doesNotMatch(h.log.lines.join(''), /secret-/);
});

test('WRK-36 WRK-63 WRK-79: each role has its own messages and scopes, and a role that cannot be composed is named', async () => {
  printed();
  let admitSpan: Parameters<Telemetry>[0]['admitSpan'];
  const events: string[] = [];
  const first = fakeRole('first', events, {
    compose: (log) => {
      log('first news');
      log('second news');
    },
  });
  const second = fakeRole('second', events, {
    compose: (log) => {
      log('second news');
      throw new Error('secret-text');
    },
  });
  const h = host({
    roles: [first.definition, second.definition],
    telemetry: (options) => {
      ({ admitSpan } = options);
      return { shutdown: () => Promise.resolve() };
    },
  });
  await h.run();
  assert.deepEqual(
    h.log.records().map(({ msg, role, failed }) => [msg, role, failed]),
    [
      ['worker starting', undefined, undefined],
      ['first news', 'first', undefined],
      ['worker diagnostic', 'first', undefined],
      ['second news', 'second', undefined],
      ['worker failed', 'second', 'role'],
    ],
  );
  assert.ok(admitSpan);
  const admit = admitSpan;
  assert.deepEqual(
    ['first.scope', 'second.scope', 'third.scope'].filter((name) => {
      const span: unknown = { instrumentationScope: { name } };
      return Reflect.apply(admit, undefined, [span]) === true;
    }),
    ['first.scope', 'second.scope'],
  );
});

const refused = () => {
  throw new Error('secret-refusal');
};

test.each([
  ['composed', { compose: refused }, ['first role closed']],
  [
    'given its source',
    { open: refused },
    ['first role closed', 'second role closed', 'first source closed'],
  ],
])(
  'WRK-23 WRK-100: when one role cannot be %s, what the others opened is closed',
  async (_step, second, closed) => {
    printed();
    const events: string[] = [];
    const h = host({
      roles: [
        fakeRole('first', events).definition,
        fakeRole('second', events, second).definition,
      ],
    });
    await h.run();
    assert.deepEqual(h.exits, [1]);
    assert.deepEqual(events, closed);
  },
);
