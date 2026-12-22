// Specification suite of the development Grafana group (infra/platform/observability/dev/REQUIREMENTS.md).
// Starts a disposable copy of the group (its own Compose project, ports and volumes, from a copy of
// the group's files), sends signals through the real observability package and reads them back
// through Grafana. Needs Docker with the pinned images and a built @offscreen/observability. It
// removes only its own project. Run alone: it starts five containers.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { waitUntilReady } from '../../../development/observability-group.mjs';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PRODUCER = fileURLToPath(
  new URL('./dev-group-producer.mjs', import.meta.url),
);
const GROUP = fileURLToPath(
  new URL('../../../development/observability-group.mjs', import.meta.url),
);
const QUERY = fileURLToPath(
  new URL('../../../development/observability-query.mjs', import.meta.url),
);
const PROJECT = `obs-spec-${randomBytes(4).toString('hex')}`;
const PASSWORD = randomBytes(18).toString('base64url');
const markers = {
  declared: randomUUID(),
  extraKey: randomUUID(),
  message: randomUUID(),
  resource: `leak-host-${randomBytes(4).toString('hex')}`,
  foreign: randomUUID(),
  web: randomUUID(),
  worker: randomUUID(),
  staging: randomUUID(),
};

let copy;
let ports;

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

function compose(...args) {
  // Relative paths, resolved by Compose from the copy: this also works with a Docker CLI that
  // runs outside the Linux file system, such as Docker Desktop's under WSL.
  return run(
    'docker',
    [
      'compose',
      '--project-name',
      PROJECT,
      '--env-file',
      'group.env',
      '--file',
      'compose.observability.yaml',
      ...args,
    ],
    { cwd: copy, timeout: 240_000 },
  );
}

async function grafana(path, { method = 'GET', body, auth = true } = {}) {
  const response = await fetch(`http://127.0.0.1:${ports.grafana}${path}`, {
    method,
    headers: {
      ...(auth
        ? {
            authorization: `Basic ${Buffer.from(`admin:${PASSWORD}`).toString('base64')}`,
          }
        : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: response.status, json, text };
}

const proxy = (uid, path) =>
  grafana(`/api/datasources/proxy/uid/${uid}${path}`);

async function prom(expr) {
  const { json } = await proxy(
    'offscreen-metrics',
    `/api/v1/query?query=${encodeURIComponent(expr)}`,
  );
  return json?.data?.result ?? [];
}

async function logs(query) {
  const start = `${(Date.now() - 3_600_000) * 1e6}`;
  const { json } = await proxy(
    'offscreen-logs',
    `/loki/api/v1/query_range?limit=500&start=${start}&query=${encodeURIComponent(query)}`,
  );
  return json?.data?.result ?? [];
}

/** Retries `check` until it returns a truthy value or the time is up; returns the last value. */
async function eventually(check, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  let value;
  while (Date.now() < deadline) {
    value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  return value;
}

async function produce(service, deployment, extra = {}) {
  await run(
    process.execPath,
    [
      PRODUCER,
      JSON.stringify({
        endpoint: `http://127.0.0.1:${ports.otlp}`,
        service,
        deployment,
        markers: { ...markers, ...extra },
      }),
    ],
    { timeout: 60_000 },
  );
}

const linesWith = async (marker) =>
  (await logs(`{service_name=~"game-.+"} | requestId="${marker}"`)).flatMap(
    (stream) => stream.values,
  );

before(
  async () => {
    copy = mkdtempSync(join(tmpdir(), 'obs-spec-'));
    cpSync(
      join(ROOT, 'compose.observability.yaml'),
      join(copy, 'compose.observability.yaml'),
    );
    for (const dir of [
      'infra/platform/observability/dev',
      'infra/platform/observability/dashboards',
    ]) {
      cpSync(join(ROOT, dir), join(copy, dir), { recursive: true });
    }
    ports = { otlp: await freePort(), grafana: await freePort() };
    writeFileSync(
      join(copy, 'group.env'),
      `OTLP_PORT=${ports.otlp}\nGRAFANA_PORT=${ports.grafana}\n`,
      { mode: 0o600 },
    );
    writeFileSync(
      join(copy, '.env.observability.grafana'),
      `GF_SECURITY_ADMIN_USER=admin\nGF_SECURITY_ADMIN_PASSWORD=${PASSWORD}\n`,
      { mode: 0o600 },
    );
    await compose('up', '--detach', '--pull', 'missing');
    await waitUntilReady({
      port: ports.grafana,
      password: PASSWORD,
      timeoutMs: 180_000,
    });
    await produce('game-api', 'development');
    await produce('game-web', 'development', {
      declared: markers.web,
      resource: undefined,
    });
    await produce('game-worker', 'development', {
      declared: markers.worker,
      resource: undefined,
    });
    await produce('game-unknown', 'development', {
      declared: markers.foreign,
      resource: undefined,
    });
    await produce('game-api', 'staging', {
      declared: markers.staging,
      resource: undefined,
    });
  },
  { timeout: 420_000 },
);

after(
  async () => {
    if (copy) {
      await compose('down', '--volumes', '--timeout', '10').catch(() => {
        void 0;
      });
      rmSync(copy, { recursive: true, force: true });
    }
  },
  { timeout: 120_000 },
);

test('OBG-1 only the OTLP and Grafana ports are published, both on loopback', async () => {
  const { stdout } = await compose('ps', '--format', 'json');
  const published = stdout
    .trim()
    .split('\n')
    .flatMap((line) => JSON.parse(line).Publishers ?? [])
    .filter((publisher) => publisher.PublishedPort);
  assert.deepEqual(
    published
      .map(({ URL: address, PublishedPort, TargetPort }) => [
        address,
        PublishedPort,
        TargetPort,
      ])
      .sort(),
    [
      ['127.0.0.1', ports.grafana, 3000],
      ['127.0.0.1', ports.otlp, 4317],
    ].sort(),
  );
});

test('OBG-2 OBG-3 OBG-8 OBG-13 a declared record from an enrolled producer reaches Loki with its trace, which Tempo holds', async () => {
  const streams = await eventually(async () => {
    const found = await logs(
      `{service_name="game-api"} | requestId="${markers.declared}"`,
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(streams, 'the declared record never arrived');
  const traceId = streams[0].stream.trace_id;
  assert.match(traceId ?? '', /^[0-9a-f]{32}$/);
  const trace = await eventually(async () => {
    const found = await proxy('offscreen-traces', `/api/traces/${traceId}`);
    return found.status === 200 ? found : undefined;
  });
  assert.ok(trace, 'Tempo does not hold the trace');
  assert.match(trace.text, /GET \/probe\/:id/);
  const { json: datasource } = await grafana(
    '/api/datasources/uid/offscreen-logs',
  );
  assert.deepEqual(
    datasource.jsonData.derivedFields.map(({ matcherRegex, datasourceUid }) => [
      matcherRegex,
      datasourceUid,
    ]),
    [['trace_id', 'offscreen-traces']],
  );
});

test('OBG-3 a signal of an unknown producer or another deployment is dropped', async () => {
  await eventually(async () => (await linesWith(markers.declared)).length > 0);
  assert.equal((await linesWith(markers.foreign)).length, 0);
  assert.equal((await linesWith(markers.staging)).length, 0);
});

test('OBG-4 undeclared messages, keys, metric names, metric keys and span scopes are dropped whole', async () => {
  await eventually(
    async () =>
      (
        await prom(
          'http_server_request_duration_seconds_count{http_route="/probe/:id"}',
        )
      ).length > 0,
  );
  assert.equal((await linesWith(markers.extraKey)).length, 0);
  assert.equal((await linesWith(markers.message)).length, 0);
  assert.deepEqual(await prom('{__name__=~"probe_undeclared.*"}'), []);
  assert.deepEqual(
    await prom(
      'http_server_request_duration_seconds_count{http_route="/probe/extra-key"}',
    ),
    [],
  );
  const { json } = await proxy(
    'offscreen-traces',
    `/api/search?tags=${encodeURIComponent('name=probe-undeclared-span')}`,
  );
  assert.deepEqual(json?.traces ?? [], []);
});

test('OBG-5 a signal is admitted whatever the version of its instrumentation', async () => {
  const series = await eventually(async () => {
    const found = await prom(
      'http_server_request_duration_seconds_count{http_route="/probe/:id",service_name="game-api"}',
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(series, 'the point of instrumentation version 9.9.9 was dropped');
});

test('OBG-6 resource attributes other than the identity are removed before storage', async () => {
  const lines = await eventually(async () => {
    const found = await logs(
      `{service_name="game-api"} | requestId="${markers.resource}"`,
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(
    lines,
    'the record with an extra resource attribute was not stored',
  );
  assert.equal(JSON.stringify(lines).includes('host_name'), false);
});

test('OBG-7 OBG-16 per signal, the Telemetry dashboard shows what the Collector received, dropped and exported', async () => {
  const dashboard = JSON.parse(
    readFileSync(
      join(
        ROOT,
        'infra/platform/observability/dashboards/shared/telemetry.json',
      ),
      'utf8',
    ),
  );
  // A rate needs an increase between two scrapes: send again once the counters have been scraped.
  // The producer sends undeclared items of every signal, so each signal has received and dropped items.
  await eventually(
    async () =>
      (await prom('otelcol_receiver_accepted_log_records')).length > 0,
  );
  await produce('game-api', 'development', {
    declared: randomUUID(),
    resource: undefined,
  });
  for (const signal of ['Log records', 'Metric points', 'Spans']) {
    const panel = dashboard.panels.find(({ title }) =>
      title.startsWith(signal),
    );
    assert.ok(panel, `no ${signal} panel`);
    const series = Object.fromEntries(
      panel.targets.map(({ legendFormat, expr }) => [legendFormat, expr]),
    );
    assert.deepEqual(Object.keys(series), [
      'Received',
      'Refused',
      'Dropped by admission',
      'Exported',
      'Export failed',
    ]);
    for (const stage of ['Received', 'Dropped by admission', 'Exported']) {
      const counted = await eventually(async () => {
        const result = await prom(
          interpolate(series[stage]).replace('2m', '10m'),
        );
        return result.some(({ value }) => Number(value[1]) > 0)
          ? result
          : undefined;
      }, 120_000);
      assert.ok(counted, `${signal}: ${stage} shows nothing after traffic`);
    }
  }
});

test('OBG-9 each backend runs with a retention', async () => {
  const { json: flags } = await proxy(
    'offscreen-metrics',
    '/api/v1/status/flags',
  );
  assert.notEqual(flags.data['storage.tsdb.retention.time'], '0s');
  const loki = await proxy('offscreen-logs', '/config');
  assert.match(loki.text, /retention_period: [1-9]/);
  const tempo = await proxy('offscreen-traces', '/status/config');
  assert.match(tempo.text, /block_retention: [1-9]/);
});

test('OBG-11 every Grafana interface needs a login and nobody can sign up', async () => {
  for (const path of [
    '/api/search',
    '/api/datasources',
    '/api/dashboards/uid/offscreen-overview',
  ]) {
    assert.equal((await grafana(path, { auth: false })).status, 401, path);
  }
  const signup = await grafana('/api/user/signup', {
    method: 'POST',
    auth: false,
    body: { email: 'x@example.test' },
  });
  assert.notEqual(signup.status, 200);
  assert.equal((await grafana('/api/search')).status, 200);
});

test('OBG-12 data sources and dashboards are provisioned and cannot be changed in the interface', async () => {
  const { json: sources } = await grafana('/api/datasources');
  assert.deepEqual(sources.map(({ uid, readOnly }) => [uid, readOnly]).sort(), [
    ['offscreen-logs', true],
    ['offscreen-metrics', true],
    ['offscreen-traces', true],
  ]);
  const { json } = await grafana('/api/dashboards/uid/offscreen-overview');
  assert.equal(json.meta.provisioned, true);
  const save = await grafana('/api/dashboards/db', {
    method: 'POST',
    body: { dashboard: json.dashboard, overwrite: true },
  });
  assert.notEqual(save.status, 200);
});

/** Panel queries use Grafana's macros and variables; the query API does not expand them. */
function interpolate(query) {
  return query
    .replaceAll('$__rate_interval', '2m')
    .replaceAll('$__auto', '2m')
    .replaceAll('$__interval', '2m')
    .replace(/\$\{(\w+):regex\}/g, '.+');
}

const dashboards = readdirSync(
  join(ROOT, 'infra/platform/observability/dashboards/shared'),
).map((file) =>
  JSON.parse(
    readFileSync(
      join(ROOT, 'infra/platform/observability/dashboards/shared', file),
      'utf8',
    ),
  ),
);

test('OBG-14 OBG-15 OBG-17 every dashboard query runs without error, and none turns missing data into zero', async () => {
  for (const dashboard of dashboards) {
    for (const panel of dashboard.panels ?? []) {
      for (const target of panel.targets ?? []) {
        const uid = target.datasource?.uid ?? panel.datasource?.uid;
        const expr = target.expr ?? '';
        assert.doesNotMatch(
          expr,
          /vector\(\s*0\s*\)|or\s+on\s*\(\s*\)\s*0/,
          `${dashboard.title}: ${panel.title}`,
        );
        const { status, json } = await grafana('/api/ds/query', {
          method: 'POST',
          body: {
            from: 'now-1h',
            to: 'now',
            queries: [
              {
                refId: 'A',
                datasource: { uid },
                expr: interpolate(expr),
                queryType: 'range',
                maxLines: 10,
              },
            ],
          },
        });
        assert.equal(
          status,
          200,
          `${dashboard.title}: ${panel.title}: ${JSON.stringify(json)}`,
        );
        assert.equal(
          json.results.A.error,
          undefined,
          `${dashboard.title}: ${panel.title}: ${json.results.A.error}`,
        );
      }
    }
  }
  assert.deepEqual(dashboards.map(({ uid }) => uid).sort(), [
    'offscreen-overview',
    'offscreen-runtime',
    'offscreen-telemetry',
  ]);
});

test('OBG-32 the Overview dashboard shows each Worker source: in flight against cap, outcomes, duration, wait and drain', () => {
  const overview = JSON.parse(
    readFileSync(
      join(
        ROOT,
        'infra/platform/observability/dashboards/shared/overview.json',
      ),
      'utf8',
    ),
  );
  const worker = overview.panels
    .flatMap((panel) => panel.targets ?? [])
    .map(({ expr }) => expr ?? '')
    .filter((expr) => expr.includes('service_name="game-worker"'));
  // Every series is told apart by role and source.
  const bySource = (pattern) =>
    worker.some(
      (expr) =>
        pattern.test(expr) &&
        /offscreen_worker_role/.test(expr) &&
        /messaging_destination_name/.test(expr),
    );
  assert.ok(bySource(/offscreen_worker_unit_active/), 'no units in flight');
  assert.ok(bySource(/offscreen_worker_unit_limit/), 'no cap');
  assert.ok(
    bySource(
      /offscreen_worker_outcome\) \(rate\(messaging_process_duration_seconds_count/,
    ),
    'no units ended by outcome, dead-lettered included',
  );
  assert.ok(
    bySource(
      /histogram_quantile\(0\.95, sum by \(le, .*messaging_process_duration_seconds_bucket/,
    ),
    'no unit duration',
  );
  assert.ok(
    bySource(
      /histogram_quantile\(0\.95, sum by \(le, .*offscreen_worker_unit_wait_duration_seconds_bucket/,
    ),
    'no wait before starting',
  );
  // A drain is recorded once, as the process stops: one sample, read directly, never by increase().
  const direct = (pattern) =>
    worker.some(
      (expr) => pattern.test(expr) && !/increase\(|rate\(/.test(expr),
    );
  assert.ok(
    bySource(/offscreen_worker_drain_duration_seconds_sum/) &&
      direct(/offscreen_worker_drain_duration_seconds_sum/),
    'no drain duration',
  );
  assert.ok(
    bySource(/offscreen_worker_drain_units_stopped_total/) &&
      direct(/offscreen_worker_drain_units_stopped_total/),
    'no units stopped by a drain',
  );
});

test('OBG-26 with Loki stopped, the Collector keeps accepting and metrics keep arriving', async () => {
  // Each producer run is a new instance, so a new series: count instances before and after.
  const instances =
    'count(http_server_request_duration_seconds_count{http_route="/probe/:id"})';
  const before = Number((await prom(instances))[0]?.value[1] ?? 0);
  await compose('stop', 'loki');
  const marker = randomUUID();
  try {
    await produce('game-api', 'development', {
      declared: marker,
      resource: undefined,
    });
    const series = await eventually(async () => {
      const found = await prom(instances);
      return Number(found[0]?.value[1] ?? 0) > before ? found : undefined;
    });
    assert.ok(series, 'metrics stopped arriving while Loki was down');
  } finally {
    await compose('start', 'loki');
  }
});

test('OBG-27 every member runs under a memory ceiling', async () => {
  const { stdout } = await compose('ps', '--quiet');
  const ids = stdout.trim().split('\n');
  assert.equal(ids.length, 5);
  const { stdout: limits } = await run('docker', [
    'inspect',
    '--format',
    '{{.HostConfig.Memory}}',
    ...ids,
  ]);
  for (const limit of limits.trim().split('\n')) {
    assert.ok(Number(limit) > 0, 'a member has no memory limit');
  }
});

test(
  'OBG-10 OBG-22 a restart keeps the data and uses the files now in the checkout',
  { timeout: 300_000 },
  async () => {
    const dashboardFile = join(
      copy,
      'infra/platform/observability/dashboards/shared/overview.json',
    );
    const overview = JSON.parse(readFileSync(dashboardFile, 'utf8'));
    writeFileSync(
      dashboardFile,
      JSON.stringify({
        ...overview,
        title: 'Offscreen | Overview after restart',
      }),
    );
    await compose('restart');
    // Through the launcher's own readiness command and the group's credential file (OBG-20).
    const { stdout } = await run(
      process.execPath,
      [
        GROUP,
        'ready',
        String(ports.grafana),
        join(copy, '.env.observability.grafana'),
      ],
      { timeout: 200_000 },
    );
    assert.equal(stdout, 'ready\n');
    assert.ok(
      (await linesWith(markers.declared)).length > 0,
      'logs were lost across the restart',
    );
    const title = await eventually(async () => {
      const { json } = await grafana('/api/dashboards/uid/offscreen-overview');
      return json?.dashboard?.title === 'Offscreen | Overview after restart'
        ? json.dashboard.title
        : undefined;
    });
    assert.ok(title, 'the restarted group did not use the changed dashboard');
  },
);

test('OBG-30 the Web request metric, failure records and spans are admitted', async () => {
  const streams = await eventually(async () => {
    const found = await logs(
      `{service_name="game-web"} |= "request failed" | reference="${markers.web}"`,
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(streams, 'the Web failure record never arrived');
  assert.equal(streams[0].stream.errorClass, 'SessionBackendError');
  const traceId = streams[0].stream.trace_id;
  const trace = await eventually(async () => {
    const found = await proxy('offscreen-traces', `/api/traces/${traceId}`);
    return found.status === 200 && found.text.includes('instrumentation-undici')
      ? found
      : undefined;
  });
  assert.ok(trace, 'Tempo does not hold the whole Web trace');
  assert.match(trace.text, /GET \/stories\/\[storyId\]/);
  assert.match(trace.text, /render route \(app\)/);
  const series = await eventually(async () => {
    const found = await prom(
      'http_server_request_duration_seconds_count{service_name="game-web",http_route="/stories/[storyId]"}',
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(series, 'the Web request duration was dropped');
});

test('OBG-31 the Overview dashboard shows the Web request rate, server errors and latency by route template', () => {
  const overview = JSON.parse(
    readFileSync(
      join(
        ROOT,
        'infra/platform/observability/dashboards/shared/overview.json',
      ),
      'utf8',
    ),
  );
  const web = overview.panels
    .flatMap((panel) => panel.targets ?? [])
    .map(({ expr }) => expr ?? '')
    .filter((expr) => expr.includes('service_name="game-web"'));
  assert.ok(
    web.some(
      (expr) =>
        /http_route/.test(expr) &&
        /rate\(http_server_request_duration_seconds_count/.test(expr),
    ),
    'no Web request rate by route',
  );
  assert.ok(
    web.some((expr) => /http_response_status_code=~"5\.\."/.test(expr)),
    'no Web server errors',
  );
  assert.ok(
    web.some((expr) =>
      /histogram_quantile\(0\.95, sum by \(le, http_route\)/.test(expr),
    ),
    'no Web latency by route',
  );
});

test('OBG-30 Web Vitals and browser error records are admitted', async () => {
  const streams = await eventually(async () => {
    const found = await logs(
      `{service_name="game-web"} |= "browser error" | reference="${markers.web}"`,
    );
    return found.length > 0 ? found : undefined;
  });
  assert.ok(streams, 'the browser error record never arrived');
  assert.equal(streams[0].stream.route, '/stories/[storyId]');
  assert.equal(streams[0].stream.errorClass, 'TypeError');
  for (const metric of [
    'offscreen_web_vitals_largest_contentful_paint_seconds_count',
    'offscreen_web_vitals_interaction_to_next_paint_seconds_count',
    'offscreen_web_vitals_cumulative_layout_shift_count',
  ]) {
    const series = await eventually(async () => {
      const found = await prom(
        `${metric}{service_name="game-web",http_route="/stories/[storyId]"}`,
      );
      return found.length > 0 ? found : undefined;
    });
    assert.ok(series, `${metric} was dropped`);
  }
});

test('OBG-31 the Overview dashboard shows Web Vitals at p75 by route template', () => {
  const overview = JSON.parse(
    readFileSync(
      join(
        ROOT,
        'infra/platform/observability/dashboards/shared/overview.json',
      ),
      'utf8',
    ),
  );
  const exprs = overview.panels
    .flatMap((panel) => panel.targets ?? [])
    .map(({ expr }) => expr ?? '');
  for (const metric of [
    'offscreen_web_vitals_largest_contentful_paint_seconds_bucket',
    'offscreen_web_vitals_interaction_to_next_paint_seconds_bucket',
    'offscreen_web_vitals_cumulative_layout_shift_bucket',
  ]) {
    assert.ok(
      exprs.some(
        (expr) =>
          expr.includes(metric) &&
          /histogram_quantile\(0\.75, sum by \(le, http_route\)/.test(expr),
      ),
      `no p75 by route for ${metric}`,
    );
  }
});

test('OBG-37 OBG-38 a Storyteller attempt is admitted whole, and the query command reads it from inside the group', async () => {
  const query = async (kind, expression) => {
    const { stdout: url } = await run(process.execPath, [
      QUERY,
      'url',
      kind,
      expression,
    ]);
    const { stdout } = await compose(
      'exec',
      '-T',
      'prometheus',
      'wget',
      '-qO-',
      url.trim(),
    );
    return JSON.parse(stdout);
  };
  const ended = await eventually(async () => {
    const found = await query(
      'logs',
      `{service_name="game-worker"} |= "story attempt ended" | storyId="${markers.worker}"`,
    );
    return found.data.result.length > 0 ? found.data.result : undefined;
  });
  assert.ok(ended, 'the attempt-end record never arrived');
  assert.equal(ended[0].stream.outcome, 'failed');
  assert.equal(ended[0].stream.reason, 'model_failure');
  const traceId = ended[0].stream.trace_id;
  const spans = await eventually(async () => {
    const found = await query(
      'traces',
      `{ span.offscreen.story.id = "${markers.worker}" }`,
    );
    if (!found.traces?.length) return undefined;
    const text = JSON.stringify(await query('trace', traceId));
    return [
      'process probe',
      'invoke_agent storyteller',
      'execute_tool read_file',
      'chat probe-model',
    ].every((name) => text.includes(name))
      ? text
      : undefined;
  });
  assert.ok(spans, 'Tempo does not hold the whole attempt trace');
  const units = await query(
    'logs',
    `{service_name="game-worker"} |= "activity completed" | unitId="${markers.worker}"`,
  );
  assert.equal(units.data.result.length, 1);
  assert.equal(
    (
      await query(
        'logs',
        `{service_name="game-worker"} | storyId="${markers.extraKey}"`,
      )
    ).data.result.length,
    0,
  );
  const up = await query('metrics', 'up{job="collector"}');
  assert.equal(up.data.result[0].value[1], '1');
});
