// What the development Collector admits from game-api, game-web and game-worker, checked against
// the producers' source so that a new message, activity or 5xx code fails here.
//
// NOT PROVEN HERE: that a real Collector parses these OTTL statements or evaluates them as read.
// These tests read collector.yaml and run its regular expressions with JavaScript.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..');
const read = (path) => readFileSync(join(root, path), 'utf8');

const collector = parseYaml(
  read('infra/platform/observability/dev/collector.yaml'),
);
const admission = collector.processors['filter/admission'];
const sanitize = collector.processors['transform/sanitize'];

// ------------------------------------------------------------ producer source

const host = read('apps/worker/src/host.ts');
const only = (text, pattern) => {
  const match = text.match(pattern);
  assert.ok(match, `source no longer matches ${pattern}`);
  return match[1];
};
const quoted = (text) => [...text.matchAll(/'([^']+)'/g)].map((m) => m[1]);

const roleMessages = quoted(
  only(host, /ROLE_DIAGNOSTICS[^=]*= new Set\(\[([\s\S]*?)\]\)/),
);
const lifecycle = [
  ...host.matchAll(/logger\.(info|error)\('(worker [a-z]+)'\)/g),
].map((m) => [m[2], m[1]]);

const types = read('packages/domain/story-play/src/activities/types.ts');
const activityNames = [
  ...only(types, /interface StoryPlayActivities \{([\s\S]*?)\n\}/).matchAll(
    /^ {2}(\w+)\(/gm,
  ),
].map((m) => m[1]);
const failureCodes = quoted(only(types, /type ActivityFailureCode =([^;]*);/));

const heldReasons = quoted(
  only(
    read('packages/domain/story-play/src/writing/attempts/close.ts'),
    /type HeldReason =([^;]*);/,
  ),
);
const reconcileSource = read(
  'packages/domain/story-play/src/execution/recovery/reconcile.ts',
);
const counters = [
  ...only(
    reconcileSource,
    /interface ReconcileReport \{([\s\S]*?)\n\}/,
  ).matchAll(/readonly (\w+): number;/g),
].map((m) => m[1]);
const batch = Number(
  only(
    read('packages/domain/story-play/src/execution/recovery/queries.ts'),
    /RECONCILE_BATCH = (\d+);/,
  ),
);
/** The words each Activity may report as its outcome. */
const OUTCOMES = {
  bind: ['bound', 'refused'],
  closeFinance: ['sealed', 'published', 'held', 'failed_known'],
  publish: ['published', 'blocked', 'refused'],
  admitOpening: ['admitted', 'exists', 'blocked', 'not_due', 'refused'],
};

const refusals = [
  ...only(
    read('apps/api/src/http/refusal-codes.ts'),
    /REFUSAL_STATUS = \{([\s\S]*?)\n\} as const/,
  ).matchAll(/^ {2}(\w+): (\d{3}),/gm),
].map((m) => [m[1], Number(m[2])]);

const WORKER_INFO = [
  'worker starting',
  'worker stopped',
  'activity started',
  'activity completed',
  'activity cancelled',
];
const WORKER_ERROR = [
  'worker failed',
  'worker diagnostic',
  ...roleMessages,
  'activity failed',
];
const API_MESSAGES = [
  'request completed',
  'request failed',
  'request aborted',
  'request exception',
  'api listening',
  'database connection error outside a request',
  'api startup failed',
  'nest warning',
  'nest error',
];
/** Admitted from game-api at WARN only. */
const API_WARN = [
  'redis connection error',
  'story play attempt start failed; left to the reconciler',
];

// ------------------------------------------------------------------- helpers

/** The one entry of `list` that starts with `prefix`. */
const entry = (list, prefix) => {
  const found = list.filter((line) => line.startsWith(prefix));
  assert.equal(found.length, 1, `exactly one entry starts with ${prefix}`);
  return found[0];
};
/** The regular expressions of one condition or statement, in order. */
const patterns = (line) =>
  [...line.matchAll(/IsMatch\((?:[^,"]|"[^"]*")+, "([^"]*)"\)/g)].map(
    (m) => new RegExp(m[1]),
  );

/** `pattern` matches every one of `accepted`, no near miss of them, and none of `rejected`. */
const admitsExactly = (pattern, accepted, rejected = []) => {
  for (const value of accepted) {
    assert.match(value, pattern);
    assert.doesNotMatch(`${value} secret`, pattern);
    assert.doesNotMatch(`secret ${value}`, pattern);
  }
  for (const value of rejected) assert.doesNotMatch(value, pattern);
  // Nothing is listed in the pattern beyond what is expected.
  // `source` writes `/` as `\/`.
  const listed = pattern.source
    .replaceAll('\\/', '/')
    .replace(/^\^\(|\)\$$/g, '')
    .split('|');
  assert.deepEqual(listed.sort(), [...accepted].sort());
};

const logConditions = admission.log_conditions;
const statements = sanitize.log_statements;
const API = 'resource.attributes["service.name"] == "game-api"';
const WORKER = 'resource.attributes["service.name"] == "game-worker"';

// --------------------------------------------------------------------- tests

test('the producer source was read', () => {
  assert.equal(roleMessages.length, 6);
  assert.equal(activityNames.length, 12);
  assert.deepEqual(failureCodes, [
    'story_play_authority_denied',
    'story_play_activity_failed',
  ]);
  assert.deepEqual(lifecycle, [
    ['worker starting', 'info'],
    ['worker stopped', 'info'],
    ['worker failed', 'error'],
  ]);
  assert.match(host, /'worker diagnostic'/);
  assert.match(host, /event === 'failed' \? 'error' : 'info'/);
  assert.match(
    read('apps/api/src/http/problem-details.filter.ts'),
    /'request exception'/,
  );
  assert.match(
    read('apps/api/src/bootstrap/request-logging.ts'),
    /'request aborted'/,
  );
  assert.match(
    read('apps/api/src/bootstrap/story-runtime.ts'),
    /logger\.warn\('redis connection error'\)/,
  );
  assert.match(
    read('apps/api/src/modules/story-play/command-dependencies.ts'),
    /this\.logger\?\.warn\(\s*'story play attempt start failed; left to the reconciler',?\s*\)/,
  );
});

test('logs and metrics admit the three services; web logs stay dropped', () => {
  for (const list of [logConditions, admission.metric_conditions]) {
    const [services] = patterns(
      entry(list, 'not IsMatch(resource.attributes["service.name"]'),
    );
    admitsExactly(
      services,
      ['game-api', 'game-web', 'game-worker'],
      ['game-admin', 'worker', ''],
    );
  }
  assert.ok(
    logConditions.includes(
      'resource.attributes["service.name"] != "game-api" and resource.attributes["service.name"] != "game-worker"',
    ),
  );
  const byService = admission.metric_conditions.filter((line) =>
    line.includes('service.name'),
  );
  // Besides the shared list: only the request duration, the pools and queries differ by service.
  assert.deepEqual(byService.slice(1), [
    'scope.name == "offscreen.http" and (resource.attributes["service.name"] != "game-api" or metric.name != "http.server.request.duration")',
    'scope.name == "offscreen.db.pool" and resource.attributes["service.name"] != "game-api" and resource.attributes["service.name"] != "game-worker"',
    'scope.name == "offscreen.db.pool" and datapoint.attributes["db.client.connection.pool.name"] == "admin" and resource.attributes["service.name"] != "game-api"',
    'scope.name == "@opentelemetry/instrumentation-pg" and (scope.version != "0.76.0" or (resource.attributes["service.name"] != "game-api" and resource.attributes["service.name"] != "game-worker"))',
  ]);
});

test('query durations are bounded to what the pg metrics module records', () => {
  const source = read(
    'packages/foundation/observability/src/postgres-metrics.ts',
  );
  const meter = only(source, /const METER = '([^']+)';/);
  const declared = JSON.parse(
    read('packages/foundation/observability/package.json'),
  ).dependencies[meter];
  const conditions = admission.metric_conditions.filter((line) =>
    line.startsWith(`scope.name == "${meter}" and `),
  );
  assert.equal(conditions.length, 3);
  assert.ok(conditions[0].includes(`scope.version != "${declared}"`));
  const name = only(
    source,
    /instrumentName: '([^']+)',\n\s+attributesProcessors/,
  );
  assert.ok(conditions[1].includes(`metric.name != "${name}"`));
  assert.equal(
    only(source, /createAllowListAttributesProcessor\(\['([^\]]+)'\]\)/),
    'db.system.name',
    'the one attribute the rules allow',
  );
  assert.match(conditions[2], /^.+\(Len\(datapoint\.attributes\) != 1 or /);
});

test('pool metrics are bounded to what the pool module records', () => {
  const source = read('packages/foundation/observability/src/pool-metrics.ts');
  const conditions = admission.metric_conditions.filter((line) =>
    line.startsWith('scope.name == "offscreen.db.pool" and '),
  );
  assert.equal(conditions.length, 10);
  assert.equal(
    only(source, /getMeter\('([^']+)'\)/),
    'offscreen.db.pool',
    'the meter the rules name',
  );
  const names = quoted(source).filter((word) =>
    /^db\.client\.connection\.(count|limit|pending_requests)$/.test(word),
  );
  assert.equal(names.length, 3);
  const listed = (text) => {
    const found = conditions.filter((line) => line.includes(text));
    assert.equal(found.length, 1, text);
    return patterns(found[0])[0];
  };
  // `[.]` is a literal dot, as in the operation names.
  assert.deepEqual(
    listed('not IsMatch(metric.name')
      .source.slice(2, -2)
      .replaceAll('[.]', '.')
      .split('|'),
    names,
  );
  admitsExactly(
    listed(
      'not IsString(datapoint.attributes["db.client.connection.pool.name"',
    ),
    quoted(only(source, /type PoolName =([^;]*);/)),
    ['primary', 'game', ''],
  );
  admitsExactly(
    listed('datapoint.attributes["db.client.connection.state"]'),
    [...source.matchAll(/'db\.client\.connection\.state': '(\w+)'/g)].map(
      (match) => match[1],
    ),
    ['active', 'waiting', ''],
  );
});

test('request duration values are bounded to what the API records', () => {
  const source = read('apps/api/src/bootstrap/request-outcome.ts');
  const methods = quoted(
    only(source, /const METHODS = new Set\(\[([\s\S]*?)\]\)/),
  );
  const pattern = (key) =>
    patterns(
      entry(
        admission.metric_conditions,
        `scope.name == "offscreen.http" and (not IsString(datapoint.attributes["${key}"])`,
      ),
    )[0];
  admitsExactly(
    pattern('http.request.method'),
    [...methods, '_OTHER'],
    ['OTHER', 'PROPFIND', 'get'],
  );
  admitsExactly(
    pattern('offscreen.http.outcome'),
    ['completed', 'aborted'],
    ['failed', ''],
  );
});

test('a route is admitted only as a pair the API reports', () => {
  const source = read('apps/api/src/bootstrap/request-outcome.ts');
  const table = only(source, /const ROUTES[^=]*= \{([\s\S]*?)\n\};/);
  const pairs = [
    ...table.matchAll(/(\w+): new Set\(\[([\s\S]*?)\]\)/g),
  ].flatMap(([, method, list]) =>
    quoted(list).map((route) => `${method} ${route}`),
  );
  assert.equal(pairs.length, 39);

  const metric = entry(
    admission.metric_conditions,
    'scope.name == "offscreen.http" and datapoint.attributes["http.route"] != nil and (',
  );
  const log = entry(statements, 'delete_key(log.attributes, "route") where ');
  const span = entry(
    admission.trace_conditions,
    'scope.name == "offscreen.http" and (span.attributes["http.route"] != nil and (',
  );
  for (const line of [metric, log, span]) {
    assert.match(line, /IsMatch\(Concat\(\[.+\], " "\), "/);
    const pattern = new RegExp(line.match(/" "\), "([^"]*)"\)/)[1]);
    admitsExactly(pattern, pairs, [
      'GET /api/stories/11111111-1111-4111-8111-111111111111',
      'GET /api/{*path}',
      'HEAD /healthz/live',
      'POST /api/me',
      'OTHER /api/me',
    ]);
  }
  // The method it is paired with is normalized first.
  assert.ok(
    statements.indexOf(log) >
      statements.findIndex((s) =>
        s.startsWith('set(log.attributes["method"], "OTHER")'),
      ),
  );
});

test('environment, instance id, scope, trace and severity limits remain', () => {
  const [instanceId] = patterns(
    entry(logConditions, 'not IsString(resource.attributes["service.instance'),
  );
  assert.match('0b8f9c52-3f7a-4d3e-9a51-2f4f6b1c8d90', instanceId);
  assert.doesNotMatch('0b8f9c52-3f7a-1d3e-9a51-2f4f6b1c8d90', instanceId);
  for (const condition of [
    'resource.attributes["deployment.environment.name"] != "development"',
    'scope.name != "@opentelemetry/instrumentation-pino" or scope.version != "0.69.0"',
    'not IsString(log.body)',
    // Only game-api records may carry a trace, and then both IDs.
    'resource.attributes["service.name"] != "game-api" and (not IsEmpty(log.trace_id) or not IsEmpty(log.span_id))',
    '(IsEmpty(log.trace_id) and not IsEmpty(log.span_id)) or (not IsEmpty(log.trace_id) and IsEmpty(log.span_id))',
    'log.severity_number != SEVERITY_NUMBER_INFO and log.severity_number != SEVERITY_NUMBER_WARN and log.severity_number != SEVERITY_NUMBER_ERROR',
  ]) {
    assert.ok(logConditions.includes(condition), condition);
  }
});

test('each service admits its own messages and not the other service’s', () => {
  const [api] = patterns(entry(logConditions, `${API} and not IsMatch`));
  const messageSet = logConditions.filter(
    (line) =>
      line.startsWith(`${WORKER} and not IsMatch(`) &&
      !line.includes('log.severity_number'),
  );
  assert.equal(messageSet.length, 1);
  const [worker] = patterns(messageSet[0]);
  const workerMessages = [...WORKER_INFO, ...WORKER_ERROR];
  // Two messages are emitted by both services, each at its own severity.
  const apiMessages = [...API_MESSAGES, ...API_WARN];
  const only = (list, other) => list.filter((name) => !other.includes(name));
  admitsExactly(api, apiMessages, [
    ...only(workerMessages, apiMessages),
    'unhandled request error',
  ]);
  admitsExactly(worker, workerMessages, [
    ...only(apiMessages, workerMessages),
    'worker restarted',
  ]);
});

test('the API warnings are admitted at WARN only', () => {
  const warn = entry(logConditions, `${API} and IsMatch(`);
  assert.ok(warn.endsWith('and log.severity_number != SEVERITY_NUMBER_WARN'));
  admitsExactly(patterns(warn)[0], API_WARN, API_MESSAGES);
});

test('an aborted request is admitted at INFO only', () => {
  assert.ok(
    logConditions.includes(
      'log.body == "request aborted" and log.severity_number != SEVERITY_NUMBER_INFO',
    ),
  );
});

test('request exception and every worker message are bound to their severity', () => {
  assert.ok(
    logConditions.includes(
      'log.body == "request exception" and log.severity_number != SEVERITY_NUMBER_ERROR',
    ),
  );
  const info = entry(logConditions, `${WORKER} and IsMatch(`);
  const error = logConditions.filter(
    (line) =>
      line.startsWith(`${WORKER} and not IsMatch(`) &&
      line.includes('log.severity_number'),
  );
  assert.equal(error.length, 1);
  assert.ok(info.endsWith('and log.severity_number != SEVERITY_NUMBER_INFO'));
  assert.ok(
    error[0].endsWith('and log.severity_number != SEVERITY_NUMBER_ERROR'),
  );
  for (const line of [info, error[0]]) {
    admitsExactly(patterns(line)[0], WORKER_INFO, WORKER_ERROR);
  }
});

test('an activity record without its required fields is dropped', () => {
  const [records, names] = patterns(
    entry(logConditions, 'IsMatch(log.body, "^activity (started|'),
  );
  for (const event of ['started', 'completed', 'cancelled', 'failed']) {
    assert.match(`activity ${event}`, records);
  }
  admitsExactly(names, activityNames, ['Publish', 'delete', '']);

  const duration = entry(logConditions, 'IsMatch(log.body, "^activity (comp');
  const [timed] = patterns(duration);
  for (const event of ['completed', 'cancelled', 'failed']) {
    assert.match(`activity ${event}`, timed);
  }
  assert.doesNotMatch('activity started', timed);
  assert.ok(
    duration.endsWith(
      'and (not IsInt(log.attributes["durationMs"]) or log.attributes["durationMs"] < 0 or log.attributes["durationMs"] > 86400000)',
    ),
  );

  const failed = entry(logConditions, 'log.body == "activity failed" and');
  assert.ok(failed.includes('(not IsString(log.attributes["failureCode"]) or'));
  admitsExactly(patterns(failed)[0], failureCodes, ['story_play_other']);
});

test('only the listed attributes survive each message', () => {
  const kept = statements.filter((line) =>
    line.startsWith('keep_keys(log.attributes'),
  );
  const completion =
    '["requestId", "responseTime", "method", "status", "route"]';
  assert.deepEqual(kept.slice(0, -1), [
    `keep_keys(log.attributes, ${completion}) where (log.body == "request completed" or log.body == "request failed" or log.body == "request aborted")`,
    'keep_keys(log.attributes, ["port"]) where log.body == "api listening"',
    'keep_keys(log.attributes, ["requestId", "status", "code"]) where log.body == "request exception"',
    'keep_keys(log.attributes, ["activity"]) where log.body == "activity started"',
    `keep_keys(log.attributes, ${JSON.stringify(['activity', 'durationMs', 'outcome', 'reason', ...counters]).replaceAll(',', ', ')}) where log.body == "activity completed"`,
    'keep_keys(log.attributes, ["activity", "durationMs"]) where log.body == "activity cancelled"',
    'keep_keys(log.attributes, ["activity", "durationMs", "failureCode"]) where log.body == "activity failed"',
  ]);
  // Everything else, including every worker lifecycle and role message, keeps nothing.
  assert.ok(kept.at(-1).startsWith('keep_keys(log.attributes, []) where not '));
  admitsExactly(
    patterns(kept.at(-1))[0],
    [
      'request completed',
      'request failed',
      'request aborted',
      'request exception',
      'api listening',
      'activity started',
      'activity completed',
      'activity cancelled',
      'activity failed',
    ],
    ['worker failed', 'worker diagnostic', ...roleMessages, 'nest error'],
  );
});

const deletes = (key) =>
  statements.filter((line) =>
    line.startsWith(`delete_key(log.attributes, "${key}") where `),
  );
const present = (key) =>
  `delete_key(log.attributes, "${key}") where log.attributes["${key}"] != nil and `;

test('an outcome survives only on the Activity that can report it', () => {
  const [byActivity, ...byValue] = deletes('outcome');
  assert.ok(
    byActivity.startsWith(
      `${present('outcome')}(not IsString(log.attributes["outcome"]) or `,
    ),
  );
  admitsExactly(patterns(byActivity)[0], Object.keys(OUTCOMES), [
    'abandon',
    'reconcile',
    'generateStep',
  ]);
  const every = [...new Set(Object.values(OUTCOMES).flat())];
  assert.equal(byValue.length, Object.keys(OUTCOMES).length);
  for (const [activity, outcomes] of Object.entries(OUTCOMES)) {
    const line = entry(
      byValue,
      `${present('outcome')}log.attributes["activity"] == "${activity}" and not IsMatch(`,
    );
    admitsExactly(patterns(line)[0], outcomes, [
      ...every.filter((word) => !outcomes.includes(word)),
      'close_refused',
      'commit_unknown',
      'secret-canary',
    ]);
  }
});

test('a reason survives only on a held close, as one of the four', () => {
  assert.equal(heldReasons.length, 4);
  const [line, ...others] = deletes('reason');
  assert.equal(others.length, 0);
  assert.ok(
    line.startsWith(
      `${present('reason')}(log.attributes["activity"] != "closeFinance" or log.attributes["outcome"] != "held" or not IsString(log.attributes["reason"]) or not IsMatch(`,
    ),
  );
  admitsExactly(patterns(line)[0], heldReasons, [
    'content-erased',
    'working_set_missing',
    'secret-canary',
  ]);
  // The outcome it depends on is validated first.
  assert.ok(
    statements.indexOf(line) > statements.indexOf(deletes('outcome').at(-1)),
  );
});

test('reconcile counts survive only on reconcile, as integers in range', () => {
  assert.equal(counters.length, 7);
  // Five classes of at most one batch each: no count of one pass can exceed this.
  const limit = 5 * batch;
  assert.equal(limit, 250);
  for (const name of counters) {
    const key = `log.attributes["${name}"]`;
    assert.deepEqual(deletes(name), [
      `${present(name)}(log.attributes["activity"] != "reconcile" or not IsInt(${key}) or ${key} < 0 or ${key} > ${limit})`,
    ]);
  }
});

test('request exception keeps only a 5xx status and a 5xx refusal code', () => {
  const serverErrors = refusals.filter(([, status]) => status >= 500);
  const unavailable = serverErrors.filter(([, status]) => status === 503);
  assert.equal(unavailable.length, 5);
  assert.deepEqual(
    serverErrors.map(([code]) => code).sort(),
    ['internal_error', ...unavailable.map(([code]) => code)].sort(),
  );

  const code = entry(statements, 'delete_key(log.attributes, "code")');
  assert.ok(code.includes('(not IsString(log.attributes["code"]) or not'));
  admitsExactly(
    patterns(code)[0],
    serverErrors.map(([name]) => name),
    refusals.filter(([, status]) => status < 500).map(([name]) => name),
  );

  // Non-integers and values above 599 are already deleted for every record.
  for (const statement of [
    'delete_key(log.attributes, "status") where log.attributes["status"] != nil and not IsInt(log.attributes["status"])',
    'delete_key(log.attributes, "status") where log.attributes["status"] != nil and (log.attributes["status"] < 100 or log.attributes["status"] > 599)',
    'delete_key(log.attributes, "status") where log.body == "request exception" and IsInt(log.attributes["status"]) and log.attributes["status"] < 500',
  ]) {
    assert.ok(statements.includes(statement), statement);
  }
  // The new fields are deleted when invalid, never rewritten.
  assert.ok(
    statements.every(
      (line) =>
        !new RegExp(
          `^set\\(log\\.attributes\\["(status|code|activity|durationMs|failureCode|outcome|reason|${counters.join('|')})"`,
        ).test(line),
    ),
  );
});

test('two game-api spans are admitted: the request span and its operations', () => {
  const conditions = admission.trace_conditions;
  for (const condition of [
    'resource.attributes["service.name"] != "game-api"',
    'resource.attributes["deployment.environment.name"] != "development"',
    'scope.name != "offscreen.http" and scope.name != "offscreen.api.operations"',
    'scope.version != ""',
    'span.trace_state != ""',
    'Len(span.events) != 0 or Len(span.links) != 0',
    'span.status.message != "" or span.status.code == STATUS_CODE_OK',
    'scope.name == "offscreen.http" and (span.kind != SPAN_KIND_SERVER or not IsEmpty(span.parent_span_id))',
    'scope.name == "offscreen.api.operations" and (span.kind != SPAN_KIND_INTERNAL or IsEmpty(span.parent_span_id))',
    'scope.name == "offscreen.api.operations" and Len(span.attributes) != 1',
  ]) {
    assert.ok(conditions.includes(condition), condition);
  }
  // A rule about HTTP attributes or about having no parent must not reach an operation span.
  for (const condition of conditions) {
    if (/http\.|SPAN_KIND_SERVER|offscreen\.operation/.test(condition)) {
      assert.match(
        condition,
        /^scope\.name == "offscreen\.(http|api\.operations)" and /,
        condition,
      );
    }
  }
  // The same resource identity as for logs and metrics.
  const identity = 'not IsString(resource.attributes["service.instance';
  assert.equal(entry(conditions, identity), entry(logConditions, identity));
  assert.deepEqual(sanitize.trace_statements, [
    'keep_keys(resource.attributes, ["service.name", "deployment.environment.name", "service.instance.id"])',
    'set(resource.schema_url, "")',
    'keep_keys(scope.attributes, [])',
    'set(scope.version, "")',
    'set(scope.schema_url, "")',
  ]);
});

test('receivers, limits, pipelines, exporters and queues are unchanged', () => {
  assert.equal(admission.error_mode, 'propagate');
  assert.equal(sanitize.error_mode, 'propagate');
  assert.deepEqual(collector.receivers.otlp.protocols, {
    grpc: {
      endpoint: '0.0.0.0:4317',
      tls: {
        cert_file: '/etc/offscreen/tls/server.crt',
        key_file: '/etc/offscreen/tls/server.key',
        client_ca_file: '/etc/offscreen/tls/ca.crt',
      },
    },
  });
  assert.deepEqual(collector.processors.memory_limiter, {
    check_interval: '1s',
    limit_mib: 384,
    spike_limit_mib: 96,
  });
  assert.deepEqual(collector.processors.batch, {
    timeout: '1s',
    send_batch_size: 512,
    send_batch_max_size: 1024,
  });
  const exporter = (endpoint) => ({
    endpoint,
    timeout: '3s',
    sending_queue: {
      enabled: true,
      sizer: 'bytes',
      queue_size: 4194304,
      num_consumers: 1,
      wait_for_result: false,
      block_on_overflow: false,
    },
    retry_on_failure: {
      enabled: true,
      initial_interval: '1s',
      max_interval: '5s',
      max_elapsed_time: '30s',
    },
  });
  assert.deepEqual(collector.exporters, {
    'otlp_grpc/tempo': {
      ...exporter('tempo:4317'),
      tls: { insecure: true },
    },
    'otlp_http/loki': exporter('http://loki:3100/otlp'),
    'otlp_http/prometheus': exporter('http://prometheus:9090/api/v1/otlp'),
  });
  const processors = [
    'memory_limiter',
    'filter/admission',
    'transform/sanitize',
    'batch',
  ];
  assert.deepEqual(collector.service.pipelines, {
    logs: {
      receivers: ['otlp'],
      processors,
      exporters: ['otlp_http/loki'],
    },
    metrics: {
      receivers: ['otlp'],
      processors,
      exporters: ['otlp_http/prometheus'],
    },
    traces: {
      receivers: ['otlp'],
      processors,
      exporters: ['otlp_grpc/tempo'],
    },
  });
});

test('the operation names are the ones the API can emit', () => {
  const source = read('apps/api/src/bootstrap/operation-tracing.ts');
  const list = source.slice(
    source.indexOf('OPERATION_NAMES = ['),
    source.indexOf('] as const'),
  );
  const names = [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
  assert.equal(names.length, 15);
  const line = entry(
    admission.trace_conditions,
    'scope.name == "offscreen.api.operations" and not IsMatch(span.name',
  );
  const [pattern] = patterns(line);
  // `[.]` is a literal dot; written this way the list needs no escaping in YAML.
  assert.deepEqual(
    pattern.source.slice(2, -2).replaceAll('[.]', '.').split('|'),
    names,
  );
  for (const name of [
    'story.delete',
    'auth.verify_sessions',
    'storyXread_view',
    'GET /api/me',
  ]) {
    assert.doesNotMatch(name, pattern);
  }
});
