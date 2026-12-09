// GRAF-D01-02 source gate: the native development observability assets, a two-project Compose render
// from synthetic fixtures, and the legacy dashboard inventory compatibility regression.
// Scope limit: `compose config` only. No daemon mutation, pulls or containers; this does not validate the
// pinned Collector/Prometheus/Grafana runtimes, which stays with the bounded native proof (PROOF.md).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import process from 'node:process';
import { dirname, join, relative, resolve } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const OBS = 'infra/platform/observability';
const COMPOSE = 'compose.observability.yaml';
const DEV = `${OBS}/dev`;
const SHARED = `${OBS}/dashboards/shared`;
const RUNTIME = '.offscreen-dev-runtime/observability';
const SECRET_PATH = '/run/offscreen/grafana-metrics-password';

const ASSETS = [
  COMPOSE,
  `${DEV}/collector.yaml`,
  `${DEV}/prometheus.yaml`,
  `${DEV}/loki.yaml`,
  `${DEV}/tempo.yaml`,
  `${DEV}/provisioning/datasources.yaml`,
  `${DEV}/provisioning/dashboards.yaml`,
  `${SHARED}/overview.json`,
  `${SHARED}/runtime.json`,
  `${SHARED}/telemetry.json`,
];

const IMAGES = {
  collector:
    'ghcr.io/open-telemetry/opentelemetry-collector-releases/opentelemetry-collector-contrib@sha256:e40d61f10c9a617cca1ffd1be4d7e2b3a4b0f0001798ff07e58cabe82e618cea',
  prometheus:
    'quay.io/prometheus/prometheus@sha256:9332054523223e2ddc18d8101799d54a4a8d823b030c53216f063a6c117773cd',
  loki: 'docker.io/grafana/loki@sha256:b43c257ccfc925d4a50b8717cac61a3b51df8c48d01847936057e5c4075a24a7',
  tempo:
    'docker.io/grafana/tempo@sha256:64e2fbd56d9c2b3412a4b430a58ea59e91a670b1e75f920a0c702213ad145044',
  grafana:
    'docker.io/grafana/grafana@sha256:d9425e704fa9dff189966b827fbc9b63befc5b443999c7b82193f1b1a73c74f7',
};

// [source relative to the checkout, container target]
const BINDS = {
  collector: [
    [`${DEV}/collector.yaml`, '/etc/otelcol-contrib/config.yaml'],
    [`${RUNTIME}/server.crt`, '/etc/offscreen/tls/server.crt'],
    [`${RUNTIME}/server.key`, '/etc/offscreen/tls/server.key'],
    [`${RUNTIME}/ca.crt`, '/etc/offscreen/tls/ca.crt'],
  ],
  prometheus: [
    [`${DEV}/prometheus.yaml`, '/etc/prometheus/prometheus.yml'],
    [`${RUNTIME}/grafana-metrics-password`, SECRET_PATH],
  ],
  loki: [[`${DEV}/loki.yaml`, '/etc/loki/config.yaml']],
  tempo: [[`${DEV}/tempo.yaml`, '/etc/tempo/config.yaml']],
  grafana: [
    [
      `${DEV}/provisioning/datasources.yaml`,
      '/etc/grafana/provisioning/datasources/offscreen.yaml',
    ],
    [`${RUNTIME}/grafana-metrics-password`, SECRET_PATH],
    [
      `${DEV}/provisioning/dashboards.yaml`,
      '/etc/grafana/provisioning/dashboards/offscreen.yaml',
    ],
    ...['overview', 'runtime', 'telemetry'].map((name) => [
      `${SHARED}/${name}.json`,
      `/etc/grafana/offscreen-dashboards/${name}.json`,
    ]),
  ],
};
const VOLUMES = {
  prometheus: ['obs-metrics', '/prometheus'],
  loki: ['obs-logs', '/loki'],
  tempo: ['obs-traces', '/var/tempo'],
  grafana: ['obs-grafana', '/var/lib/grafana'],
};

const PROJECTS = [
  {
    dir: 'a',
    project: 'offscreen-fixture-a',
    OTLP_PORT: '14317',
    GRAFANA_PORT: '13000',
    OBS_UID: '1234',
    OBS_GID: '2345',
  },
  {
    dir: 'b',
    project: 'offscreen-fixture-b',
    OTLP_PORT: '24317',
    GRAFANA_PORT: '23000',
    OBS_UID: '3456',
    OBS_GID: '4567',
  },
];
const INTERPOLATED = ['OTLP_PORT', 'GRAFANA_PORT', 'OBS_UID', 'OBS_GID'];

const read = (p) => readFileSync(join(root, p), 'utf8');
const yaml = (p) => parseYaml(read(p));

let scratch;
before(() => {
  scratch = realpathSync(mkdtempSync(join(tmpdir(), 'offscreen-obs-d1-')));
  chmodSync(scratch, 0o700);
});
after(() => {
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

// ------------------------------------------------------------------ render

function fixture({ dir, ...values }, omit) {
  const target = join(scratch, dir);
  for (const asset of ASSETS) {
    mkdirSync(dirname(join(target, asset)), { recursive: true });
    copyFileSync(join(root, asset), join(target, asset));
  }
  mkdirSync(join(target, RUNTIME), { recursive: true, mode: 0o700 });
  for (const name of [
    'server.crt',
    'server.key',
    'ca.crt',
    'grafana-metrics-password',
  ]) {
    writeFileSync(join(target, RUNTIME, name), `fixture-${dir}-${name}\n`);
  }
  writeFileSync(
    join(target, '.env.observability.grafana'),
    `GF_SECURITY_ADMIN_USER=fixture-admin-${dir}\nGF_SECURITY_ADMIN_PASSWORD=fixture-admin-password-${dir}\n`,
  );
  writeFileSync(
    join(target, '.env.observability.ports'),
    INTERPOLATED.filter((key) => key !== omit)
      .map((key) => `${key}=${values[key]}\n`)
      .join(''),
  );
  return target;
}

function composeConfig(target, project) {
  const env = { ...process.env };
  for (const key of Object.keys(env)) {
    if (
      key.startsWith('COMPOSE_') ||
      key.startsWith('GF_') ||
      INTERPOLATED.includes(key) ||
      key === 'DOCKER_HOST' ||
      key === 'DOCKER_CONTEXT'
    ) {
      delete env[key];
    }
  }
  return spawnSync(
    'docker',
    [
      'compose',
      '--project-name',
      project,
      '--project-directory',
      target,
      '--env-file',
      join(target, '.env.observability.ports'),
      '-f',
      join(target, COMPOSE),
      'config',
      '--format',
      'json',
    ],
    { env, encoding: 'utf8', timeout: 60_000 },
  );
}

const rendered = new Map();
function render(spec) {
  if (!rendered.has(spec.dir)) {
    const result = composeConfig(fixture(spec), spec.project);
    assert.equal(
      result.status,
      0,
      'compose config must succeed (Docker Compose is required)',
    );
    rendered.set(spec.dir, JSON.parse(result.stdout));
  }
  return rendered.get(spec.dir);
}

// A Windows Docker CLI reached from WSL reports bind sources as UNC paths.
const posix = (p) => p.replaceAll('\\', '/');

test('image pins equal the lock and the five selected digests', () => {
  const lock = Object.fromEntries(
    read(`${OBS}/locks/images.tsv`)
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split('\t')),
  );
  const source = yaml(COMPOSE).services;
  assert.deepEqual(Object.keys(source), Object.keys(IMAGES));
  for (const [name, image] of Object.entries(IMAGES)) {
    assert.equal(lock[name], image);
    assert.equal(source[name].image, image);
  }
});

test('each project renders only the selected scoped services, ports, network and volumes', () => {
  for (const spec of PROJECTS) {
    const config = render(spec);
    assert.equal(config.name, spec.project);
    assert.deepEqual(
      Object.keys(config.services).sort(),
      Object.keys(IMAGES).sort(),
    );

    const published = [];
    for (const [name, service] of Object.entries(config.services)) {
      assert.equal(service.image, IMAGES[name]);
      for (const forbidden of [
        'container_name',
        'restart',
        'privileged',
        'cap_add',
        'devices',
        'pid',
        'ipc',
        'network_mode',
        'volumes_from',
        'secrets',
        'configs',
        'expose',
      ]) {
        assert.equal(service[forbidden], undefined, `${name} ${forbidden}`);
      }
      assert.equal(service.deploy.restart_policy, undefined);
      assert.deepEqual(service.security_opt, ['no-new-privileges:true']);
      assert.deepEqual(Object.keys(service.networks), ['observability']);
      for (const port of service.ports ?? []) {
        published.push([name, port.host_ip, port.published, port.target]);
      }

      const binds = service.volumes.filter((v) => v.type === 'bind');
      assert.equal(binds.length, BINDS[name].length, `${name} bind count`);
      for (const [index, [source, target]] of BINDS[name].entries()) {
        const bind = binds[index];
        assert.equal(bind.target, target);
        assert.ok(
          posix(bind.source).endsWith(
            `/${relative(tmpdir(), join(scratch, spec.dir, source))}`,
          ),
          `${name} ${target} source pairing`,
        );
        assert.equal(bind.read_only, true);
        assert.equal(bind.bind.create_host_path, false);
      }
      assert.deepEqual(
        service.volumes
          .filter((v) => v.type !== 'bind')
          .map((v) => [v.type, v.source, v.target]),
        VOLUMES[name] ? [['volume', ...VOLUMES[name]]] : [],
      );
      assert.ok(
        service.volumes.every((v) => !/docker\.sock/.test(posix(v.source))),
      );
    }

    assert.deepEqual(published.sort(), [
      ['collector', '127.0.0.1', spec.OTLP_PORT, 4317],
      ['grafana', '127.0.0.1', spec.GRAFANA_PORT, 3000],
    ]);
    assert.deepEqual(Object.keys(config.networks), ['observability']);
    assert.equal(config.networks.observability.external, undefined);
    assert.equal(
      config.networks.observability.name,
      `${spec.project}_observability`,
    );
    assert.deepEqual(
      Object.keys(config.volumes).sort(),
      Object.values(VOLUMES)
        .map(([name]) => name)
        .sort(),
    );
    for (const [key, volume] of Object.entries(config.volumes)) {
      assert.deepEqual(volume, { name: `${spec.project}_${key}` });
    }
  }
});

test('credential scopes, native users and native Grafana authentication are exact', () => {
  for (const spec of PROJECTS) {
    const { services } = render(spec);
    assert.equal(services.collector.user, `${spec.OBS_UID}:${spec.OBS_GID}`);
    for (const name of ['prometheus', 'loki', 'tempo', 'grafana']) {
      assert.equal(services[name].user, undefined, `${name} native user`);
    }
    assert.deepEqual(
      Object.entries(services)
        .filter(([, s]) => s.group_add !== undefined)
        .map(([name, s]) => [name, s.group_add]),
      Object.keys(services)
        .filter((name) => name === 'prometheus' || name === 'grafana')
        .map((name) => [name, [spec.OBS_GID]]),
    );

    const holders = (pattern) =>
      Object.entries(services)
        .filter(([, s]) => s.volumes.some((v) => pattern.test(posix(v.source))))
        .map(([name]) => name)
        .sort();
    assert.deepEqual(holders(/\/grafana-metrics-password$/), [
      'grafana',
      'prometheus',
    ]);
    assert.deepEqual(holders(/\/server\.key$/), ['collector']);
    assert.deepEqual(holders(/\/server\.crt$/), ['collector']);
    assert.deepEqual(holders(/\/ca\.crt$/), ['collector']);
    assert.deepEqual(holders(/(ca\.key|client[^/]*)$/), []);

    for (const name of ['collector', 'prometheus', 'loki', 'tempo']) {
      assert.equal(services[name].environment, undefined, `${name} env`);
    }
    assert.deepEqual(services.grafana.environment, {
      GF_ANALYTICS_CHECK_FOR_PLUGIN_UPDATES: 'false',
      GF_ANALYTICS_CHECK_FOR_UPDATES: 'false',
      GF_ANALYTICS_REPORTING_ENABLED: 'false',
      GF_AUTH_ANONYMOUS_ENABLED: 'false',
      GF_AUTH_LOGIN_COOKIE_NAME: `grafana_${spec.project}`,
      // `compose config` re-escapes the literal `$` of Grafana's file provider.
      GF_METRICS_BASIC_AUTH_PASSWORD: `$$__file{${SECRET_PATH}}`,
      GF_METRICS_BASIC_AUTH_USERNAME: 'offscreen-metrics',
      GF_METRICS_ENABLED: 'true',
      GF_PLUGINS_PREINSTALL_AUTO_UPDATE: 'false',
      GF_PLUGINS_PREINSTALL_DISABLED: 'true',
      GF_SECURITY_ADMIN_PASSWORD: `fixture-admin-password-${spec.dir}`,
      GF_SECURITY_ADMIN_USER: `fixture-admin-${spec.dir}`,
      GF_SERVER_ROOT_URL: `http://127.0.0.1:${spec.GRAFANA_PORT}`,
      GF_USERS_ALLOW_SIGN_UP: 'false',
    });
  }
  assert.deepEqual(yaml(COMPOSE).services.grafana.env_file, [
    '.env.observability.grafana',
  ]);

  const jobs = yaml(`${DEV}/prometheus.yaml`).scrape_configs;
  assert.deepEqual(
    jobs.map((j) => [j.job_name, j.static_configs[0].targets]),
    [
      ['collector', ['collector:8888']],
      ['prometheus', ['prometheus:9090']],
      ['loki', ['loki:3100']],
      ['tempo', ['tempo:3200']],
      ['grafana', ['grafana:3000']],
    ],
  );
  const grafana = jobs.find((j) => j.job_name === 'grafana');
  assert.deepEqual(grafana.basic_auth, {
    username: 'offscreen-metrics',
    password_file: SECRET_PATH,
  });
  assert.equal(grafana.follow_redirects, false);
  assert.ok(
    jobs.filter((j) => j !== grafana).every((j) => j.basic_auth === undefined),
  );
});

test('two projects differ only in their own names, ports, ids and fixtures', () => {
  const normalized = PROJECTS.map((spec) => {
    let text = JSON.stringify(render(spec));
    for (const [value, token] of [
      [spec.project, 'PROJECT'],
      [spec.OTLP_PORT, 'OTLP'],
      [spec.GRAFANA_PORT, 'UI'],
      [spec.OBS_UID, 'UID'],
      [spec.OBS_GID, 'GID'],
      [`fixture-admin-password-${spec.dir}`, 'PASSWORD'],
      [`fixture-admin-${spec.dir}`, 'ADMIN'],
    ]) {
      text = text.replaceAll(value, token);
    }
    const config = JSON.parse(text);
    for (const service of Object.values(config.services)) {
      for (const volume of service.volumes) {
        if (volume.type !== 'bind') continue;
        const marker = `/${relative(tmpdir(), join(scratch, spec.dir))}/`;
        const source = posix(volume.source);
        assert.ok(source.includes(marker), 'bind stays inside its project');
        volume.source = source.slice(source.indexOf(marker) + marker.length);
      }
    }
    return config;
  });
  assert.deepEqual(normalized[0], normalized[1]);
});

test('a missing interpolation value refuses the render', () => {
  for (const key of INTERPOLATED) {
    const spec = { ...PROJECTS[0], dir: `missing-${key}` };
    const result = composeConfig(fixture(spec, key), spec.project);
    assert.notEqual(result.status, 0, key);
    assert.ok(result.stderr.includes(key), key);
  }
});

// ---------------------------------------------------------------- dashboards

const strings = (value, out = []) => {
  if (typeof value === 'string') out.push(value);
  else if (value && typeof value === 'object') {
    Object.values(value).forEach((child) => strings(child, out));
  }
  return out;
};

const dashboards = () =>
  ['overview', 'runtime', 'telemetry'].map((name) =>
    JSON.parse(read(`${SHARED}/${name}.json`)),
  );

const isLogPanel = (panel) => panel.datasource?.type === 'loki';
const API_ERRORS = 'Recent API 5xx diagnostic records';

const REQUEST_DURATION = 'http_server_request_duration_seconds';
const isRequestPanel = (panel) =>
  panel.targets?.some((t) => t.expr.includes(REQUEST_DURATION));

// The dashboards with only their runtime and pipeline metric panels.
const metricDashboards = () =>
  dashboards().map((d) => ({
    ...d,
    panels: d.panels.filter(
      (p) => p.type !== 'row' && !isLogPanel(p) && !isRequestPanel(p),
    ),
  }));

test('provisioning, UIDs, panel inventory, datasource references and links are stable', () => {
  assert.deepEqual(
    yaml(`${DEV}/provisioning/datasources.yaml`).datasources.map((d) => [
      d.uid,
      d.type,
      d.url,
      d.editable,
    ]),
    [
      ['offscreen-metrics', 'prometheus', 'http://prometheus:9090', false],
      ['offscreen-logs', 'loki', 'http://loki:3100', false],
      ['offscreen-traces', 'tempo', 'http://tempo:3200', false],
    ],
  );
  // The one link between datasources: a log record's trace ID opens that trace.
  assert.deepEqual(
    yaml(`${DEV}/provisioning/datasources.yaml`).datasources.map(
      (d) => d.jsonData?.derivedFields,
    ),
    [
      undefined,
      [
        {
          name: 'trace_id',
          matcherType: 'label',
          matcherRegex: 'trace_id',
          url: '$${__value.raw}',
          urlDisplayLabel: 'Open trace',
          datasourceUid: 'offscreen-traces',
        },
      ],
      undefined,
    ],
  );
  const { providers } = yaml(`${DEV}/provisioning/dashboards.yaml`);
  assert.equal(providers.length, 1);
  assert.equal(providers[0].type, 'file');
  assert.equal(providers[0].allowUiUpdates, false);
  assert.equal(providers[0].editable, false);
  assert.equal(providers[0].options.path, '/etc/grafana/offscreen-dashboards');

  const all = dashboards();
  const uids = all.map((d) => d.uid);
  assert.deepEqual(uids, [
    'offscreen-overview',
    'offscreen-runtime',
    'offscreen-telemetry',
  ]);
  const [overview, runtime, telemetry] = all;
  assert.deepEqual(
    overview.panels.map((p) => [p.type, p.title]),
    [
      ['timeseries', 'Last runtime sample age'],
      ['timeseries', 'Backend scrape success'],
      ['row', 'HTTP | API request metrics'],
      ['timeseries', 'API completed requests per second'],
      ['timeseries', 'API 5xx responses per second'],
      ['timeseries', 'API duration of all completed responses p50 / p95'],
      ['timeseries', 'API aborted requests per second'],
      ['timeseries', 'API requests per second by method and route'],
      ['timeseries', 'API response duration p95 by method and route'],
      ['logs', 'Recent API 5xx diagnostic records'],
      ['row', 'Gameplay | observed log events, not current story state'],
      ['timeseries', 'Worker activity duration p95 by activity'],
      ['timeseries', 'Worker technical failures by activity'],
      ['timeseries', 'Business outcomes reported per interval'],
      ['timeseries', 'Reconcile failed-row observations per interval'],
      [
        'logs',
        'Recent held, refused, blocked and failed reconciliation records',
      ],
    ],
  );
  assert.equal(
    new Set(overview.panels.map((p) => p.id)).size,
    overview.panels.length,
  );
  assert.deepEqual(
    runtime.panels.map((p) => [p.type, p.title]),
    [
      ['timeseries', 'Event loop utilization'],
      ['timeseries', 'Observed fresh heap used'],
      ['timeseries', 'Heap used by space'],
      [
        'row',
        "Database connection pools | each process's own pool, not the server",
      ],
      ['timeseries', 'Pool entries idle and not idle'],
      ['timeseries', 'Pool connection limit'],
      ['timeseries', 'Non-idle pool utilization'],
      ['timeseries', 'Requests waiting for a pool connection'],
      [
        'row',
        'PostgreSQL client queries | measured in each process, not on the server',
      ],
      ['timeseries', 'Observed PostgreSQL client queries per second'],
      ['timeseries', 'PostgreSQL client query duration p50 / p95'],
      ['timeseries', 'PostgreSQL client query duration mean'],
    ],
  );
  assert.equal(telemetry.panels.length, 3);
  const datasource = { type: 'prometheus', uid: 'offscreen-metrics' };
  const logs = { type: 'loki', uid: 'offscreen-logs' };
  const targets = new Set([...uids.map((uid) => `/d/${uid}`), '/explore']);
  for (const dashboard of all) {
    assert.equal(dashboard.editable, false);
    assert.equal(dashboard.id, undefined);
    for (const link of dashboard.links) {
      assert.ok(targets.has(link.url), `${dashboard.uid} link ${link.url}`);
    }
    for (const variable of dashboard.templating.list) {
      assert.deepEqual(variable.datasource, datasource);
    }
    for (const panel of dashboard.panels) {
      if (panel.type === 'row') continue;
      assert.equal(panel.links, undefined);
      assert.equal(panel.fieldConfig?.defaults.links, undefined);
      const expected = isLogPanel(panel) ? logs : datasource;
      assert.deepEqual(panel.datasource, expected);
      for (const target of panel.targets) {
        assert.deepEqual(target.datasource, expected);
      }
    }
  }
});

test('metric queries select only actual families and jobs, without trace or RED placeholders', () => {
  const all = metricDashboards();
  const expressions = all.flatMap((d) =>
    d.panels.flatMap((p) => p.targets.map((t) => t.expr)),
  );
  const families = new Set(
    expressions.flatMap((expr) =>
      [...expr.matchAll(/([a-z_][a-z0-9_]*)\{/g)].map((m) => m[1]),
    ),
  );
  assert.deepEqual([...families].sort(), [
    'db_client_connection_count',
    'db_client_connection_limit',
    'db_client_connection_pending_requests',
    'db_client_operation_duration_seconds_bucket',
    'db_client_operation_duration_seconds_count',
    'db_client_operation_duration_seconds_sum',
    'nodejs_eventloop_utilization_ratio',
    'otelcol_exporter_sent_log_records',
    'otelcol_exporter_sent_metric_points',
    'otelcol_receiver_accepted_log_records',
    'otelcol_receiver_accepted_metric_points',
    'otelcol_receiver_refused_log_records',
    'otelcol_receiver_refused_metric_points',
    'up',
    'v8js_memory_heap_used_bytes',
  ]);

  const scrapeJobs = yaml(`${DEV}/prometheus.yaml`).scrape_configs.map(
    (j) => j.job_name,
  );
  const selectors = new Set(
    expressions.flatMap((expr) =>
      [...expr.matchAll(/\bjob=~?"([^"]*)"/g)].map((m) => m[1]),
    ),
  );
  assert.deepEqual([...selectors].sort(), [
    '${job:regex}',
    'collector',
    scrapeJobs.join('|'),
  ]);
  // Applications are discovered from the runtime metric itself, so a new one
  // needs no dashboard edit.
  const [overview, runtime] = all;
  assert.equal(
    overview.panels[0].targets[0].expr,
    'time() - max by (job, instance) (timestamp(nodejs_eventloop_utilization_ratio))',
  );
  const jobVariable = runtime.templating.list[0];
  for (const query of [jobVariable.query, jobVariable.definition]) {
    assert.equal(
      query,
      'label_values(nodejs_eventloop_utilization_ratio, job)',
    );
  }
  assert.equal(jobVariable.allValue, '.*');
  for (const value of strings(all)) {
    assert.doesNotMatch(value, /game-/, 'no hardcoded application job');
  }

  const text = all.flatMap((d) => [
    d.title,
    ...d.panels.flatMap((p) => [p.title, p.description]),
  ]);
  for (const value of [...text, ...expressions]) {
    assert.doesNotMatch(
      value,
      /\btrac(e|es|ing)\b|\bspans?\b|traces_|spanmetrics|http_(server|request)|request rate|error rate|\blatency\b/i,
    );
  }
  for (const value of strings(all)) {
    assert.doesNotMatch(value, /offscreen-traces|^tempo$/);
  }
});

test('log queries count each request once, use admitted names and invent no values', () => {
  const [overview] = dashboards();
  const queries = overview.panels
    .filter((p) => isLogPanel(p) && p.title !== API_ERRORS)
    .flatMap((p) => p.targets.map((t) => t.expr));
  const { log_statements: statements } = yaml(`${DEV}/collector.yaml`)
    .processors['transform/sanitize'];

  for (const query of queries) {
    assert.match(query, /^[^{]*\{service_name="game-worker"\}/);
    // `or vector(0)` would draw a zero where there is no telemetry.
    assert.doesNotMatch(query, /vector\(|request exception/);
    for (const [, field] of query.matchAll(
      /(?:unwrap |\| |by \()(responseTime|durationMs|outcome|reason|failed|status|activity|failureCode)\b/g,
    )) {
      assert.ok(
        statements.some((s) => s.includes(`"${field}"`)),
        `Collector keeps ${field}`,
      );
    }
  }
});

test('the API 5xx panel lists records by status and message and counts nothing', () => {
  const [overview] = dashboards();
  const panel = overview.panels.find((p) => p.title === API_ERRORS);
  assert.equal(panel.type, 'logs');
  assert.deepEqual(
    panel.targets.map((t) => t.expr),
    [
      '{service_name="game-api"} |~ "request (completed|failed|aborted)" | status >= 500 | __error__="" | line_format "{{__line__}}: {{.status}} {{.method}} {{.route}} {{.requestId}}"',
      '{service_name="game-api"} |= "request exception" | line_format "{{__line__}}: {{.status}} {{.code}} {{.requestId}}"',
    ],
  );
});

test('request queries keep abandoned requests apart and invent no values', () => {
  const [overview] = dashboards();
  const queries = overview.panels
    .filter(isRequestPanel)
    .flatMap((p) => p.targets.map((t) => t.expr));
  assert.equal(queries.length, 7);
  for (const query of queries) {
    assert.match(query, /\{service_name="game-api"[,}]/);
    assert.match(query, /\[\$__rate_interval\]/);
    assert.doesNotMatch(query, /vector\(/);
  }
  // Besides the aborted panel, only the rate by route reads abandoned requests; completed
  // counts, 5xx and durations exclude them.
  assert.deepEqual(
    queries.filter((q) => !q.includes('offscreen_http_outcome="completed"')),
    [
      `sum(rate(${REQUEST_DURATION}_count{service_name="game-api",offscreen_http_outcome="aborted"}[$__rate_interval]))`,
      `label_replace(sum by (http_request_method, http_route) (rate(${REQUEST_DURATION}_count{service_name="game-api"}[$__rate_interval])), "http_route", "unclassified", "http_route", "")`,
    ],
  );
  const byRoute = queries.find((q) => q.includes('sum by (le, http_request'));
  assert.ok(byRoute.startsWith('histogram_quantile(0.95, '));
  assert.ok(byRoute.includes('http_route!="",'));
  const left = byRoute.match(/http_route!~"([^"]*)"/)[1].split('|');
  assert.deepEqual(left, [
    '/healthz/live',
    '/healthz/ready',
    '/api/stories/:storyId/events',
    '/api/dev/stories/:storyId/events',
  ]);
});

test('pool queries read current values per process and pool, and invent none', () => {
  const [, runtime] = dashboards();
  const panels = runtime.panels.filter((p) =>
    p.targets?.some((t) => t.expr.includes('db_client_connection')),
  );
  assert.equal(panels.length, 4);
  for (const panel of panels) {
    const [{ expr, legendFormat }] = panel.targets;
    assert.doesNotMatch(expr, /rate\(|increase\(|sum\b|avg\b|vector\(/);
    assert.ok(legendFormat.includes('{{db_client_connection_pool_name}}'));
    // Every series read is limited to the selection and to the last 60 seconds. A selector
    // holds Grafana's own `${...}` variables.
    const selectors = [
      ...expr.matchAll(
        /(timestamp\()?db_client\w+\{(?:\$\{[^}]*\}|[^}$])*\}(\) < 60)?/g,
      ),
    ];
    assert.ok(selectors.length >= 2);
    assert.equal(
      selectors.filter(([, timestamp, bound]) => timestamp && bound).length,
      selectors.length / 2,
    );
    for (const [selector] of selectors) {
      assert.ok(selector.includes('job=~"${job:regex}"'));
      assert.ok(selector.includes('instance=~"${instance:regex}"'));
    }
  }
  assert.match(
    panels[2].targets[0].expr,
    /^100 \* \(.+state="used".+\) \/ ignoring \(db_client_connection_state\) \(db_client_connection_limit/,
  );
});

test('query duration panels aggregate per process, with no outcome and no invented value', () => {
  const [, runtime] = dashboards();
  const queries = runtime.panels
    .flatMap((p) => p.targets ?? [])
    .map((t) => t.expr)
    .filter((expr) => expr.includes('db_client_operation_duration'));
  assert.equal(queries.length, 4);
  for (const expr of queries) {
    assert.doesNotMatch(expr, /vector\(|\bor\b|error|status|outcome/);
    assert.match(expr, /sum by \((le, )?job, instance\) \(rate\(/);
    for (const [selector] of expr.matchAll(
      /db_client\w+\{(?:\$\{[^}]*\}|[^}$])*\}/g,
    )) {
      assert.ok(selector.includes('job=~"${job:regex}"'));
      assert.ok(selector.includes('instance=~"${instance:regex}"'));
    }
  }
});

test('the PromQL fixture keeps nine assertions over the actual runtime queries', () => {
  const fixtureTests = JSON.parse(
    read(`${OBS}/tests/fixtures/d1/promql-tests.json`),
  ).tests;
  const assertions = fixtureTests.flatMap((t) => t.promql_expr_test);
  assert.equal(assertions.length, 9);
  const shape = (expr) => expr.replace(/\b(job|instance)=~"[^"]*"/g, '$1=~"_"');
  const runtime = new Set(
    dashboards()[1].panels.flatMap((p) =>
      (p.targets ?? []).map((t) => shape(t.expr)),
    ),
  );
  for (const { expr } of assertions) {
    assert.ok(runtime.has(shape(expr)), 'fixture query matches a panel');
  }
});
