// Specification tests of the development Grafana group (infra/platform/observability/dev/REQUIREMENTS.md)
// and, where they need a running group, of its dashboards (../../platform/observability/dashboards/REQUIREMENTS.md),
// on a disposable copy of it, which the applications of dev-group-producer.ts send to. Needs Docker with
// the pinned images and a built @offscreen/observability. dev-group-restart.integration.ts holds what
// stops or restarts a member.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import process from 'node:process';
import { afterAll, beforeAll, describe, test, vi } from 'vitest';
import { z } from 'zod';
import {
  CREDENTIALS,
  DASHBOARDS,
  DevGroup,
  eventually,
  interpolate,
  readDashboard,
} from './dev-group.fixture.ts';
import { sendMetrics } from './dev-group-metrics.ts';
import { ROOT, run } from './disposable-group.fixture.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

let group: DevGroup;

/** The marker in the records of each application. */
let api: string;
let web: string;
let worker: string;

beforeAll(async () => {
  group = await DevGroup.create();
  await group.start();
  [api, web, worker] = await Promise.all([
    group.produce('game-api'),
    group.produce('game-web'),
    group.produce('game-worker'),
  ]);
});

afterAll(() => group.files.remove());

test('OBG-1 only the OTLP and Grafana ports are published, both on loopback', async () => {
  const published = await group.files.publishedPorts();
  assert.deepEqual(published.sort(), [
    ['collector', '127.0.0.1', group.ports.otlp, 4317],
    ['grafana', '127.0.0.1', group.ports.grafana, 3000],
  ]);
});

test('OBG-3 a declared record from an enrolled producer reaches Loki', async () => {
  const record = await group.arrived(
    `{service_name="game-api"} | requestId="${api}"`,
  );
  assert.equal(record.route, '/probe/:id');
});

test('OBG-8 Loki indexes logs only by service and deployment', async () => {
  await group.arrived(`{service_name="game-api"} | requestId="${api}"`);
  const labels = await group.read('/loki/api/v1/labels', 'offscreen-logs');
  assert.deepEqual(
    z.object({ data: z.array(z.string()) }).parse(JSON.parse(labels)).data,
    ['deployment_environment_name', 'service_name'],
  );
});

/** Follows the link that Grafana makes from the trace id of a log record. */
async function linkedTrace(record: Record<string, string>): Promise<string> {
  const source = await group.read('/api/datasources/uid/offscreen-logs');
  const [link] = z
    .object({
      jsonData: z.object({
        derivedFields: z.array(
          z.object({ matcherRegex: z.string(), datasourceUid: z.string() }),
        ),
      }),
    })
    .parse(JSON.parse(source)).jsonData.derivedFields;
  assert.ok(link, 'Loki’s data source has no link');
  const id = record[link.matcherRegex] ?? '';
  assert.match(id, /^[0-9a-f]{32}$/);
  return eventually(() => group.read(`/api/traces/${id}`, link.datasourceUid));
}

test('OBG-8 OBG-13 the link of a log record opens its trace in Tempo', async () => {
  const record = await group.arrived(
    `{service_name="game-api"} | requestId="${api}"`,
  );
  assert.match(await linkedTrace(record), /GET \/probe\/:id/);
});

test.each([
  ['an unknown producer', 'game-unknown', 'development'],
  ['another deployment', 'game-api', 'staging'],
])(
  'OBG-3 a signal of an unknown producer or another deployment is dropped: %s',
  async (_, service, deployment) => {
    const dropped = await group.produce(service, { deployment });
    // What an admitted application sent afterwards is there, so the first had its time.
    const later = await group.produce('game-api');
    await group.arrived(`{service_name=~".+"} | requestId="${later}"`);
    assert.deepEqual(
      await group.logs(`{service_name=~".+"} | requestId="${dropped}"`),
      [],
    );
  },
);

describe('OBG-4 what is undeclared is dropped whole, while what was sent after it is there', () => {
  test.each(['extra-key', 'message'])('a log record: %s', async (kind) => {
    await group.arrived(`{service_name="game-api"} | requestId="${api}"`);
    assert.deepEqual(
      await group.logs(
        `{service_name="game-api"} | requestId="${api}-${kind}"`,
      ),
      [],
    );
  });

  test.each([
    ['name', '{__name__=~"probe_undeclared.*"}'],
    [
      'attribute key',
      'http_server_request_duration_seconds_count{http_route="/probe/extra-key"}',
    ],
  ])('a metric: %s', async (_, undeclared) => {
    await group.measured(
      'http_server_request_duration_seconds_count{http_route="/probe/:id"}',
    );
    assert.deepEqual(await group.metrics(undeclared), []);
  });

  test('a span of another scope', async () => {
    await eventually(async () => {
      const declared = await group.traces('{ name = "GET /probe/:id" }');
      assert.ok(declared.length > 0);
    });
    assert.deepEqual(
      await group.traces('{ name = "probe-undeclared-span" }'),
      [],
    );
  });
});

test('OBG-5 a signal is admitted whatever the version of its instrumentation', async () => {
  await group.measured(
    'http_server_request_duration_seconds_count{http_route="/probe/:id",service_name="game-api"}',
  );
});

test('OBG-3 resource attributes other than the identity are removed before storage', async () => {
  const record = await group.arrived(
    `{service_name="game-api"} | requestId="${api}-resource"`,
  );
  assert.ok(!('host_name' in record));
});

test('OBG-9 each backend runs with a retention', async () => {
  const flags = await group.read('/api/v1/status/flags', 'offscreen-metrics');
  assert.match(flags, /"storage\.tsdb\.retention\.time":"[1-9]/);
  const loki = await group.read('/config', 'offscreen-logs');
  assert.match(loki, /retention_period: [1-9]/);
  const tempo = await group.read('/status/config', 'offscreen-traces');
  assert.match(tempo, /block_retention: [1-9]/);
});

test('OBG-11 every Grafana interface needs a login', async () => {
  for (const path of [
    '/api/search',
    '/api/datasources',
    '/api/dashboards/uid/offscreen-home',
  ]) {
    const { status } = await group.grafana(path, { auth: false });
    assert.equal(status, 401, path);
    await group.read(path);
  }
});

test('OBG-11 nobody can sign up', async () => {
  const signup = await group.grafana('/api/user/signup', {
    auth: false,
    body: { email: 'x@example.test' },
  });
  assert.notEqual(signup.status, 200);
});

test('OBG-12 the three data sources are provisioned and cannot be changed in the interface', async () => {
  const sources = z
    .array(z.object({ uid: z.string(), readOnly: z.boolean() }))
    .parse(JSON.parse(await group.read('/api/datasources')));
  assert.deepEqual(sources.map(({ uid, readOnly }) => [uid, readOnly]).sort(), [
    ['offscreen-logs', true],
    ['offscreen-metrics', true],
    ['offscreen-traces', true],
  ]);
});

test.each([
  'offscreen-home',
  'offscreen-api',
  'offscreen-web',
  'offscreen-worker',
  'offscreen-storyteller',
  'offscreen-dependencies',
  'offscreen-runtime',
  'offscreen-telemetry',
])(
  'OBG-12 a dashboard is provisioned and cannot be changed in the interface: %s',
  async (uid) => {
    const { dashboard } = z
      .object({ dashboard: z.unknown() })
      .parse(JSON.parse(await group.read(`/api/dashboards/uid/${uid}`)));
    const save = await group.grafana('/api/dashboards/db', {
      body: { dashboard, overwrite: true },
    });
    assert.notEqual(save.status, 200);
  },
);

test('OBG-20 the launcher’s readiness check accepts the group', async () => {
  const { stdout } = await run(process.execPath, [
    join(ROOT, 'infra/development/observability-group.ts'),
    'ready',
    group.ports.grafana,
    join(group.files.folder, CREDENTIALS),
  ]);
  assert.equal(stdout, 'ready\n');
});

test('DEV-4 every member runs under a memory ceiling', async () => {
  await group.files.assertMemoryCeilings(5);
});

test.todo('OBG-28 the group’s steady memory under ordinary traffic');

test('OBG-37 the Web request’s failure record and spans are admitted', async () => {
  const record = await group.arrived(
    `{service_name="game-web"} |= "request failed" | reference="${web}"`,
  );
  assert.equal(record.errorClass, 'SessionBackendError');
  const found = await linkedTrace(record);
  assert.match(found, /GET \/stories\/\[storyId\]/);
  assert.match(found, /render route \(app\)/);
  assert.match(found, /instrumentation-undici/);
});

test('OBG-37 the browser error record is admitted', async () => {
  const record = await group.arrived(
    `{service_name="game-web"} |= "browser error" | reference="${web}"`,
  );
  assert.equal(record.route, '/stories/[storyId]');
  assert.equal(record.errorClass, 'TypeError');
});

test.each([
  'http_server_request_duration_seconds_count',
  'offscreen_web_vitals_largest_contentful_paint_seconds_count',
  'offscreen_web_vitals_interaction_to_next_paint_seconds_count',
  'offscreen_web_vitals_cumulative_layout_shift_count',
])('OBG-37 a Web metric is admitted: %s', async (metric) => {
  await group.measured(
    `${metric}{service_name="game-web",http_route="/stories/[storyId]"}`,
  );
});

test('OBG-37 the records and the whole trace of an attempt are admitted', async () => {
  const ended = await group.arrived(
    `{service_name="game-worker"} |= "story attempt ended" | storyId="${worker}"`,
  );
  assert.equal(ended.outcome, 'failed');
  assert.equal(ended.reason, 'model_failure');
  await group.arrived(
    `{service_name="game-worker"} |= "activity completed" | unitId="${worker}"`,
  );
  const found = await linkedTrace(ended);
  for (const name of [
    'process probe',
    'invoke_agent storyteller',
    'execute_tool read_file',
    'chat probe-model',
  ]) {
    assert.ok(found.includes(name), name);
  }
});

describe.each(['game-api', 'game-worker'])(
  'OBG-37 what the memory caches of %s report',
  (service) => {
    test.each([
      'offscreen_cache_requests_total{offscreen_cache_outcome="hit",',
      'offscreen_cache_load_duration_seconds_count{',
      'offscreen_cache_evictions_total{',
    ])('is admitted: %s', async (metric) => {
      await group.measured(
        `${metric}offscreen_cache_name="probe",service_name="${service}"}`,
      );
    });
  },
);

test.each(['game-api', 'game-worker'])(
  'OBG-37 the duration of the object storage calls of %s is admitted',
  async (service) => {
    await group.measured(
      `offscreen_object_storage_operation_duration_seconds_count{offscreen_object_storage_operation="get",offscreen_object_storage_outcome="completed",service_name="${service}"}`,
    );
  },
);

test.each(['game-api', 'game-worker'])(
  'OBG-37 the duration of the Redis commands of %s is admitted',
  async (service) => {
    await group.measured(
      `offscreen_redis_command_duration_seconds_count{offscreen_redis_command="publish",offscreen_redis_outcome="completed",service_name="${service}"}`,
    );
  },
);

test.each(['game-api', 'game-worker'])(
  'OBG-37 the duration of the Workflow starts of %s is admitted',
  async (service) => {
    await group.measured(
      `offscreen_temporal_workflow_start_duration_seconds_count{offscreen_temporal_outcome="completed",offscreen_temporal_workflow_type="storyAttemptWorkflow",service_name="${service}"}`,
    );
  },
);

test('OBG-37 the duration of the API’s calls to Stripe is admitted', async () => {
  await group.measured(
    'offscreen_billing_stripe_operation_duration_seconds_count{offscreen_billing_stripe_operation="read_price",offscreen_billing_stripe_outcome="completed",service_name="game-api"}',
  );
});

test('OBG-37 an attempt record with an undeclared key is dropped', async () => {
  await group.arrived(`{service_name="game-worker"} | storyId="${worker}"`);
  assert.deepEqual(
    await group.logs(
      `{service_name="game-worker"} | storyId="${worker}-extra-key"`,
    ),
    [],
  );
});

test.each(['commands', 'story notices', 'previews'])(
  'OBG-37 the report of the API’s %s connection to Redis is admitted',
  async (connection) => {
    await group.arrived(
      `{service_name="game-api"} |= "redis ${connection} connection" | report="${api}"`,
    );
  },
);

test.each(
  ['commands', 'previews'].flatMap((connection) =>
    ['unreachable', 'rejected', 'silent', 'lost', 'restored'].map(
      (word) => `redis ${connection} connection ${word}`,
    ),
  ),
)('OBG-37 the Worker’s record is admitted: %s', async (message) => {
  await group.arrived(`{service_name="game-worker"} |= "${message}"`);
});

test.each([
  'off',
  'config_invalid',
  'span_rejected',
  'shutdown_failed',
  'start_failed',
])(
  'OBG-37 what the Worker says of agent tracing is admitted with its role: %s',
  async (word) => {
    await group.arrived(
      `{service_name="game-worker"} |= "agent_tracing_${word}" | role="story-play"`,
    );
  },
);

test.each([
  {
    message: 'account erasure step failed',
    fields: { step: 'details', failure: 'refused', sqlstate: 'P0001' },
  },
  {
    message: 'account erasure is late',
    fields: { count: '1', oldestAgeSeconds: '2764802' },
  },
  {
    message: 'worker command ended',
    fields: {
      command: 'erase-accounts',
      erased: '2',
      unfinished: '1',
      overdue: '1',
    },
  },
])(
  'OBG-37 the erasure’s record is admitted with its fields, and dropped with a key beside it: $message',
  async ({ message, fields }) => {
    const record = await group.arrived(
      `{service_name="game-worker"} |= "${message}"`,
    );
    for (const [name, value] of Object.entries(fields)) {
      assert.equal(record[name], value, name);
    }
    assert.deepEqual(
      await group.logs(
        '{service_name="game-worker"} | undeclaredField="erasure"',
      ),
      [],
    );
  },
);

test.each([
  [
    'an undeclared key beside an API report',
    () => `{service_name="game-api"} | report="${api}-extra-key"`,
  ],
  [
    'an undeclared key beside a Worker report',
    () => '{service_name="game-worker"} | undeclaredField="redis"',
  ],
  [
    'a word no report has, and the replaced messages',
    () =>
      '{service_name=~"game-api|game-worker"} |~ "connection flapping|redis error|redis connection error"',
  ],
])(
  'OBG-4 what is undeclared of a Redis record is dropped: %s',
  async (_, undeclared) => {
    // Records sent after it are there, so it had its time.
    await group.arrived(`{service_name="game-worker"} | storyId="${worker}"`);
    await group.arrived(`{service_name="game-api"} | requestId="${api}"`);
    assert.deepEqual(await group.logs(undeclared()), []);
  },
);

test('OBG-37 the API’s record of an unreached Temporal is admitted, and dropped with a key beside it', async () => {
  await group.arrived(
    '{service_name="game-api"} |= "temporal cannot be reached"',
  );
  await group.arrived(`{service_name="game-api"} | requestId="${api}"`);
  assert.deepEqual(
    await group.logs('{service_name="game-api"} | undeclaredField="temporal"'),
    [],
  );
});

test.each(['game-api', 'game-worker'])(
  'OBG-37 the Model Execution records of %s are admitted with their fields',
  async (service) => {
    const marker = service === 'game-api' ? api : worker;
    const record = await group.arrived(
      `{service_name="${service}"} |= "usage warned of a model call settlement" | usageAttemptId="${marker}"`,
    );
    assert.equal(record.costUsd, '0.5');
    assert.equal(record.operationId, marker);
    assert.equal(record.tries, '2');
    assert.equal(record.failure, 'lock_timeout');
    assert.equal(record.reason, 'credit_short');
    await eventually(async () => {
      const lines = await group.logs(
        `{service_name="${service}"} |~ "^(model call|usage warned|reconciled|supplier record)" | usageAttemptId="${marker}"`,
      );
      const found = lines.flatMap(({ values }) =>
        values.map(([, line]) => line),
      );
      assert.equal(new Set(found).size, 15);
    });
  },
);

/** What `pnpm dev:service observability query` does once it knows the group is this checkout's. */
async function queryFromInside(kind: string, expression: string) {
  const { stdout: address } = await run(process.execPath, [
    join(ROOT, 'infra/development/observability-query.ts'),
    'url',
    kind,
    expression,
  ]);
  return group.files.compose(
    ...['exec', '-T', 'prometheus', 'wget', '-qO-', address],
  );
}

test.each([
  ['metrics', () => 'up{job="collector"}', /"value":\[[\d.]+,"1"\]/],
  [
    'logs',
    () => `{service_name="game-worker"} | storyId="${worker}"`,
    /story attempt ended/,
  ],
  ['traces', () => `{ span.offscreen.story.id = "${worker}" }`, /"traceID"/],
])(
  'OBG-38 the query command reads the group from inside: %s',
  async (kind, expression, answer) => {
    await eventually(async () => {
      assert.match(await queryFromInside(kind, expression()), answer);
    });
  },
);

test('OBG-38 the query command reads one trace from inside', async () => {
  const { trace_id: id = '' } = await group.arrived(
    `{service_name="game-worker"} |= "story attempt ended" | storyId="${worker}"`,
  );
  await eventually(async () => {
    assert.match(await queryFromInside('trace', id), /chat probe-model/);
  });
});

describe('the dashboards', () => {
  beforeAll(async () => {
    // A rate of the Collector's own counters needs a scrape before this traffic and one after it.
    await group.measured('otelcol_receiver_accepted_metric_points');
    const endpoint = `http://127.0.0.1:${group.ports.otlp}`;
    await Promise.all([
      sendMetrics(endpoint, 'game-api'),
      sendMetrics(endpoint, 'game-web'),
      sendMetrics(endpoint, 'game-worker'),
      group.produce('game-api'),
    ]);
  });

  test.each([
    'home.json',
    'api.json',
    'web.json',
    'worker.json',
    'storyteller.json',
    'dependencies.json',
    'runtime.json',
    'telemetry.json',
  ])(
    'GRF-22 GRF-23 every query of a dashboard runs without error, and shows no data where there is none: %s',
    async (file) => {
      for (const { title, targets } of readDashboard(file).panels) {
        for (const target of targets) {
          await group.drawn(target);
          // Before the group started, so nothing was measured.
          const before = await group.drawn(target, {
            from: 'now-3h',
            to: 'now-2h',
          });
          assert.deepEqual(before, [], title);
        }
      }
    },
  );

  /** Every query of the panel draws a series with these labels. */
  async function shows(
    file: string,
    title: string,
    labels: readonly string[],
    without: readonly string[] = [],
  ): Promise<void> {
    const panel = readDashboard(file).panels.find(
      (each) => each.title === title,
    );
    assert.ok(panel, `no panel "${title}"`);
    for (const target of panel.targets) {
      if (without.includes(target.legendFormat ?? '')) {
        continue;
      }
      await eventually(async () => {
        const series = await group.drawn(target);
        assert.ok(
          series.some((each) => labels.every((name) => each[name])),
          `${title}: ${target.expr} draws ${JSON.stringify(series)}`,
        );
      });
    }
  }

  test.each([
    'API requests',
    'API failed requests',
    'API request duration',
    'API last report',
    'Web requests',
    'Web failed requests',
    'Web request duration',
    'Web last report',
    'Worker units',
    'Worker failed units',
    'Worker unit duration',
    'Worker last report',
    'Storyteller attempts',
    'Storyteller failed attempts',
    'Storyteller attempt duration',
    'Storyteller last report',
  ])('GRF-5 Home shows for a service that reports: %s', async (title) => {
    await shows('home.json', title, []);
  });

  test('GRF-21 the Telemetry dashboard shows whether each store answers', async () => {
    await shows('telemetry.json', 'Backend scrape success', ['job']);
  });

  /** What the API and Web show alike of their requests; the table by route draws a series for each route. */
  const requests: [string, string[]][] = [
    ['Requests now', []],
    ['Failed requests now', []],
    ['Aborted requests now', []],
    ['Request duration now', []],
    ['Requests', []],
    ['Failed requests', []],
    ['Request duration', []],
    ['Requests by method and route', ['http_request_method', 'http_route']],
  ];

  test.each(requests)(
    'GRF-7 the API dashboard shows: %s',
    async (title, labels) => {
      await shows('api.json', title, labels);
    },
  );

  test.each(requests)(
    'GRF-8 the Web dashboard shows: %s',
    async (title, labels) => {
      await shows('web.json', title, labels);
    },
  );

  test.each<[string, string[]]>([
    ['Largest contentful paint', []],
    ['Interaction to next paint', []],
    ['Cumulative layout shift', []],
    ['Web Vitals by route', ['http_route']],
  ])('GRF-9 the Web dashboard shows: %s', async (title, labels) => {
    await shows('web.json', title, labels);
  });

  const source = ['offscreen_worker_role', 'messaging_destination_name'];

  test.each<[string, string[]]>([
    ['Units now', []],
    ['Failed units now', []],
    ['Unit duration now', []],
    ['Work in hand now', []],
    ['Units by outcome', ['offscreen_worker_outcome']],
    ['Failed units', []],
    ['Unit duration', []],
    ['Work in hand against the limit', []],
    ['Wait before starting', []],
    ['Work by role and source', source],
    ['Stops by role and source', source],
  ])('GRF-11 the Worker dashboard shows: %s', async (title, labels) => {
    await shows('worker.json', title, labels);
  });

  test.each<[string, string[]]>([
    ['Source connected', source],
    ['Units never started', []],
  ])('GRF-12 the Worker dashboard shows: %s', async (title, labels) => {
    await shows('worker.json', title, labels);
  });

  test('GRF-11 GRF-12 the first unit that a process gives up or never starts is counted', async () => {
    const rare = (
      readDashboard('worker.json').panels.find(
        ({ title }) => title === 'Work by activity',
      )?.targets ?? []
    ).filter(
      ({ expr }) =>
        expr.includes('offscreen_worker_outcome="dead_lettered"') ||
        expr.includes('unit_unstarted_total'),
    );
    assert.equal(rare.length, 2);
    for (const { expr } of rare) {
      await eventually(async () => {
        // The process counted two of each, and nothing stood before its first count.
        const [counted] = await group.metrics(interpolate(expr));
        assert.equal(counted?.value[1], '2', expr);
      });
    }
  });

  test.each([
    'offscreen_story_attempt_duration_seconds_count{offscreen_story_attempt_outcome="failed",offscreen_story_attempt_reason="deadline",offscreen_story_step_kind="continuation",offscreen_story_mode="scripted"}',
    'gen_ai_client_operation_duration_seconds_count{gen_ai_request_model="probe",offscreen_model_call_outcome="accepted",offscreen_model_call_dispatch="sent"}',
    'gen_ai_client_token_usage_sum{gen_ai_provider_name="scripted",gen_ai_token_type="output"}',
    'offscreen_model_call_cost_sum{gen_ai_provider_name="scripted",gen_ai_request_model="probe"}',
  ])(
    'OBG-37 what the Worker measures of the Storyteller is admitted: %s',
    async (metric) => {
      await group.measured(metric);
    },
  );

  test.todo('GRF-12 the Worker dashboard shows the state of each source');

  test('GRF-13 the Worker dashboard shows its work by activity', async () => {
    await shows('worker.json', 'Work by activity', [
      'offscreen_worker_unit_kind',
    ]);
  });

  const attempt = 'offscreen_story_attempt_outcome';

  test.each<[string, string[]]>([
    ['Attempts now', []],
    ['Failed attempts now', []],
    ['Attempt duration now', []],
    ['Attempts by outcome and reason', [attempt]],
    ['Failed attempts', []],
    ['Attempt duration', []],
    [
      'Attempts by kind and mode',
      ['offscreen_story_step_kind', 'offscreen_story_mode'],
    ],
  ])('GRF-14 the Storyteller dashboard shows: %s', async (title, labels) => {
    await shows('storyteller.json', title, labels);
  });

  test('GRF-14 a failed attempt draws its reason', async () => {
    await shows('storyteller.json', 'Attempts by outcome and reason', [
      attempt,
      'offscreen_story_attempt_reason',
    ]);
  });

  test.each<[string, string[]]>([
    ['Known cost now', []],
    ['Model calls by outcome', ['offscreen_model_call_outcome']],
    ['Failed model calls', []],
    ['Model call duration', []],
    ['Model calls by model', ['gen_ai_request_model']],
    ['Tokens in and out', ['gen_ai_token_type']],
    ['Known cost', ['gen_ai_request_model']],
  ])('GRF-15 the Storyteller dashboard shows: %s', async (title, labels) => {
    await shows('storyteller.json', title, labels);
  });

  test.each<[string, string[]]>([
    ['Model supplier failed calls now', []],
    ['Model supplier calls by operation', ['gen_ai_request_model']],
  ])(
    'GRF-17 the Dependencies dashboard shows of the model supplier: %s',
    async (title, labels) => {
      await shows('dependencies.json', title, labels);
    },
  );

  test('GRF-16 the Storyteller dashboard lists a failed attempt, with the id of its trace', async () => {
    const [list] =
      readDashboard('storyteller.json').panels.find(
        ({ title }) => title === 'Recent failed attempts',
      )?.targets ?? [];
    assert.ok(list);
    const record = await group.arrived(interpolate(list.expr));
    assert.equal(record.outcome, 'failed');
    assert.match(record.trace_id ?? '', /^[0-9a-f]{32}$/);
  });

  test.todo('GRF-11 the Worker’s panels show the data of a running Worker');
  test('GRF-4 the link of a duration panel finds the traces of its service', async () => {
    const { spec } = z
      .object({
        spec: z.object({
          elements: z.record(
            z.string(),
            z.object({
              spec: z.object({
                title: z.string(),
                links: z.array(z.object({ url: z.string() })).optional(),
              }),
            }),
          ),
        }),
      })
      .parse(
        JSON.parse(await readFile(join(ROOT, DASHBOARDS, 'api.json'), 'utf8')),
      );
    const link = Object.values(spec.elements).find(
      (each) => each.spec.title === 'Request duration',
    )?.spec.links?.[0];
    assert.ok(link);
    const panes = z
      .record(
        z.string(),
        z.object({ queries: z.array(z.object({ query: z.string() })) }),
      )
      .parse(
        JSON.parse(
          new URL(link.url, 'http://grafana').searchParams
            .get('panes')
            ?.replaceAll(/\$\{__(?:from|to)\}/g, '0') ?? '{}',
        ),
      );
    const [query] = Object.values(panes).flatMap(({ queries }) => queries);
    assert.ok(query);
    await eventually(async () => {
      assert.ok((await group.traces(query.query)).length > 0, query.query);
    });
  });

  test('GRF-29 the mark of a start is drawn for a process that started', async () => {
    const { spec } = z
      .object({
        spec: z.object({
          annotations: z.array(
            z.object({
              spec: z.object({
                query: z.object({ spec: z.object({ expr: z.string() }) }),
              }),
            }),
          ),
        }),
      })
      .parse(
        JSON.parse(await readFile(join(ROOT, DASHBOARDS, 'home.json'), 'utf8')),
      );
    const [starts] = spec.annotations;
    assert.ok(starts);
    await eventually(async () => {
      const marked = await group.drawn({
        expr: starts.spec.query.spec.expr,
        datasource: { uid: 'offscreen-metrics' },
      });
      assert.ok(
        marked.some(({ service_name: service }) => service === 'game-api'),
        JSON.stringify(marked),
      );
    });
  });
  test.todo(
    'GRF-31 a series that is no longer reported shows no further value',
  );
  test.todo(
    'GRF-32 the dashboard that an alert names shows what the alert measures',
  );
  test('OBG-56 from a trace, Grafana opens its log records', async () => {
    const { trace_id: id = '' } = await group.arrived(
      `{service_name="game-worker"} |= "story attempt ended" | storyId="${worker}"`,
    );
    const { jsonData } = z
      .object({
        jsonData: z.object({
          tracesToLogsV2: z.object({
            datasourceUid: z.literal('offscreen-logs'),
            customQuery: z.literal(true),
            query: z.string(),
          }),
        }),
      })
      .parse(
        JSON.parse(await group.read('/api/datasources/uid/offscreen-traces')),
      );
    const { query } = jsonData.tracesToLogsV2;
    assert.match(id, /^[0-9a-f]{32}$/);
    assert.ok(query.includes('${__trace.traceId}'), query);
    const records = await group.logs(
      query.replaceAll('${__trace.traceId}', id),
    );
    assert.ok(records.length > 0, query);
  });

  test('GRF-11 dead-lettered units are an outcome of their own', async () => {
    const { targets } =
      readDashboard('worker.json').panels.find(
        ({ title }) => title === 'Units by outcome',
      ) ?? {};
    const [ended] = targets ?? [];
    assert.ok(ended);
    await eventually(async () => {
      const series = await group.drawn(ended);
      assert.deepEqual(
        series.map((each) => each.offscreen_worker_outcome).sort(),
        ['completed', 'dead_lettered'],
      );
    });
  });

  test.each(readDashboard('runtime.json').panels.map(({ title }) => title))(
    'GRF-19 the Node runtime dashboard shows for each process: %s',
    async (title) => {
      await shows('runtime.json', title, ['job', 'instance']);
    },
  );

  test.each<[string, string[]]>([
    ['Redis failed commands now', []],
    ['Object storage failed calls now', []],
    ['Temporal failed starts now', []],
    ['Stripe failed calls now', []],
    ['Calls by dependency and program', ['dependency', 'job']],
    ['PostgreSQL queries', ['job']],
    ['PostgreSQL query duration', []],
    ['Redis commands by outcome', ['offscreen_redis_outcome']],
    ['Redis failed commands', ['job']],
    ['Redis command duration', []],
    ['Redis commands by operation', ['offscreen_redis_command']],
    [
      'Object storage calls by operation',
      ['offscreen_object_storage_operation'],
    ],
    ['Temporal starts by operation', ['offscreen_temporal_workflow_type']],
    ['Stripe calls by operation', ['offscreen_billing_stripe_operation']],
  ])('GRF-17 the Dependencies dashboard shows: %s', async (title, labels) => {
    await shows('dependencies.json', title, labels);
  });

  test.each<[string, string[]]>([
    ['Cache requests answered from the cache', ['offscreen_cache_name']],
    ['Cache load duration', ['offscreen_cache_name']],
    ['Cache entries pushed out', ['offscreen_cache_name']],
    ['Caches by name and program', ['offscreen_cache_name', 'job']],
  ])('GRF-18 the Dependencies dashboard shows: %s', async (title, labels) => {
    await shows('dependencies.json', title, labels);
  });

  test.each([
    'Log records/s: received, dropped, exported',
    'Metric points/s: received, dropped, exported',
    'Spans/s: received, dropped, exported',
  ])(
    'GRF-20 the Telemetry dashboard shows what the Collector received, dropped and exported: %s',
    async (title) => {
      // Nothing was refused and no export failed here.
      await shows('telemetry.json', title, [], ['Refused', 'Export failed']);
    },
  );
});
