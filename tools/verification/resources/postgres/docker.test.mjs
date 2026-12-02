import assert from 'node:assert/strict';
import test from 'node:test';

import { VERIFY_RUN_LABEL, VERIFY_RUNTIME_ROLE } from './docker-plan.mjs';
import {
  assertAllocatedLoopbackPortBinding,
  assertLoopbackPortBinding,
  assertPreStartContainerState,
  assertRequestedLoopbackPortBinding,
  buildPostgresDockerCreateArgs,
  createPostgresDockerResource,
  sanitizePostgresResourcePublicFacts,
  waitForPgIsReady,
} from './docker.mjs';

const RUN_ID = 'run-abc123';
const IMAGE_ID =
  '665dc7b37ac52a17e298511414c21d23ffa4e6a6ef6225b3e5d59c7afb35e994';
const CONTAINER_ID = 'abcabcabcabc123456789abc';
const CONTAINER_NAME = 'offscreen-verify-pg-deadbeef';
const HOST_PORT = 55432;

/** @returns {import('./docker-plan.mjs').CommandResult} */
function ok(stdout = '') {
  return { ok: true, stdout, stderr: '' };
}

function basePlan(overrides = {}) {
  return {
    schemaVersion: 1,
    kind: 'postgres',
    profile: 'single',
    live: false,
    runId: RUN_ID,
    dockerContext: 'default',
    image: 'docker.io/library/postgres:17.11-bookworm',
    imageId: IMAGE_ID,
    imagePulled: false,
    containerName: CONTAINER_NAME,
    labels: { [VERIFY_RUN_LABEL]: RUN_ID },
    database: 'offscreen_db_test',
    adminRole: 'verify_admin',
    runtimeRole: VERIFY_RUNTIME_ROLE,
    limits: {
      memoryMiB: 768,
      cpus: 1,
      maxConnections: 100,
      tmpfsDataMiB: 256,
    },
    credentials: {
      adminPassword: 'a'.repeat(64),
      runtimePassword: 'b'.repeat(64),
    },
    ...overrides,
  };
}

/**
 * Accurate docker inspect shape. REQUESTED publication lives in HostConfig.PortBindings in every state; the ALLOCATED host binding
 * exists in NetworkSettings.Ports only while running (a created or exited container reports none).
 */
function containerInspectJson({
  runId = RUN_ID,
  imageId = IMAGE_ID,
  hostPort = HOST_PORT,
  status = 'created',
  hostIp = '127.0.0.1',
  requestedPorts,
  requestedHostPort = '',
  allocatedPorts,
  publishAllPorts = false,
  networkMode = 'bridge',
} = {}) {
  const running = status === 'running';
  return {
    Id: CONTAINER_ID,
    Image: `sha256:${imageId}`,
    State: { Status: status },
    Config: { Labels: { [VERIFY_RUN_LABEL]: runId } },
    NetworkSettings: {
      Ports: running
        ? (allocatedPorts ?? {
            '5432/tcp': [{ HostIp: hostIp, HostPort: String(hostPort) }],
          })
        : {},
    },
    HostConfig: {
      NetworkMode: networkMode,
      PublishAllPorts: publishAllPorts,
      PortBindings:
        requestedPorts === undefined
          ? { '5432/tcp': [{ HostIp: hostIp, HostPort: requestedHostPort }] }
          : requestedPorts,
      Tmpfs: { '/var/lib/postgresql/data': 'rw,size=268435456' },
    },
    Mounts: [],
  };
}

class FakePgClient {
  static instances = [];

  constructor(config) {
    this.config = config;
    this.ended = false;
    this.runtimeReady = false;
    FakePgClient.instances.push(this);
  }

  async connect() {}

  async query(sql) {
    if (/CREATE ROLE/i.test(sql)) {
      this.runtimeReady = true;
      return { rows: [] };
    }
    if (/BEGIN|COMMIT|ROLLBACK|ALTER|GRANT/i.test(sql)) {
      return { rows: [] };
    }
    if (/current_database/i.test(sql)) {
      const role = this.config.user;
      return {
        rows: [
          {
            database: 'offscreen_db_test',
            role,
            version: 'PostgreSQL 17.11 on x86_64-pc-linux-gnu',
          },
        ],
      };
    }
    if (/rolsuper/i.test(sql)) {
      const superuser = this.config.user === VERIFY_RUNTIME_ROLE ? false : true;
      return { rows: [{ rolsuper: superuser }] };
    }
    throw new Error(`unexpected sql in fake client: ${sql.slice(0, 40)}`);
  }

  async end() {
    this.ended = true;
  }
}

/**
 * Functional fake of the docker CLI with real state transitions. `inspect` customizes the requested/allocated shape; `initial`
 * seeds a pre-existing (reconciled) container; `afterStart` overrides the running-state shape only (e.g. a missing allocation).
 */
function buildFakeDocker({
  inspect = {},
  afterStart = {},
  initial = 'created',
  readyAfterStart = 1,
  wrongLabel = false,
  readinessStall = false,
} = {}) {
  const state = {
    status: initial,
    execAttempts: 0,
    started: initial === 'running',
    calls: [],
  };

  function inspectPayload() {
    return containerInspectJson({
      ...inspect,
      ...(state.status === 'running' ? afterStart : {}),
      status: state.status,
      runId: wrongLabel ? 'foreign-run' : RUN_ID,
    });
  }

  const run = (command, args) => {
    state.calls.push(args[0]);
    const key = `${command} ${args.join(' ')}`;
    if (command === 'docker' && args[0] === 'create') {
      state.status = 'created';
      return ok(`${CONTAINER_ID}\n`);
    }
    if (command === 'docker' && args[0] === 'start') {
      state.status = 'running';
      state.started = true;
      return ok(CONTAINER_ID);
    }
    if (command === 'docker' && args[0] === 'inspect') {
      if (args[2] === '--format' && args[3] === '{{.Id}}') {
        return ok(`${CONTAINER_ID}\n`);
      }
      if (args[2] === '--format' && args[3] === '{{json .}}') {
        const asArray = args[1] === CONTAINER_ID;
        const body = asArray ? [inspectPayload()] : inspectPayload();
        return ok(JSON.stringify(body));
      }
    }
    if (command === 'docker' && args[0] === 'exec') {
      state.execAttempts += 1;
      if (readinessStall) {
        return ok('/var/run/postgresql:5432 - no response\n');
      }
      if (state.started && state.execAttempts >= readyAfterStart) {
        return ok('/var/run/postgresql:5432 - accepting connections\n');
      }
      return ok('/var/run/postgresql:5432 - no response\n');
    }
    return { ok: false, stdout: '', stderr: `unexpected ${key}` };
  };
  run.state = state;
  return run;
}

class WrongRoleFakePgClient extends FakePgClient {
  async query(sql) {
    if (/current_database/i.test(sql)) {
      return {
        rows: [
          {
            database: 'offscreen_db_test',
            role: 'postgres',
            version: 'PostgreSQL 17.11 on x86_64-pc-linux-gnu',
          },
        ],
      };
    }
    return super.query(sql);
  }
}

test('buildPostgresDockerCreateArgs closes env file path and profile limits', () => {
  const plan = basePlan();
  const args = buildPostgresDockerCreateArgs(plan, '/tmp/verify.env');
  assert.match(args.join(' '), /--env-file \/tmp\/verify\.env/);
  assert.match(args.join(' '), /--label offscreen\.verify\.run=run-abc123/);
  assert.match(args.join(' '), /max_connections=100/);
  assert.ok(args.includes('127.0.0.1::5432'));
  assert.ok(args.includes(`--memory`));
  assert.ok(args.includes('768m'));
  assert.ok(
    args.includes(
      `docker.io/library/postgres:17.11-bookworm@sha256:${IMAGE_ID}`,
    ),
  );
});

test('assertLoopbackPortBinding refuses non-loopback hosts', () => {
  const bad = assertLoopbackPortBinding(
    containerInspectJson({ hostIp: '0.0.0.0' }),
  );
  assert.equal(bad.ok, false);
  assert.equal(bad.reason, 'port-not-loopback');
});

test('createPostgresDockerResource completes fake create/start/auth', async () => {
  const plan = basePlan();
  const run = buildFakeDocker();
  const result = await createPostgresDockerResource({
    profile: 'single',
    run,
    plan,
    Client: FakePgClient,
    sleep: async () => {},
    now: (() => {
      let t = 1_000;
      return () => {
        t += 100;
        return t;
      };
    })(),
  });
  assert.equal(result.ok, true);
  assert.equal(result.publicFacts.runtimeRole, VERIFY_RUNTIME_ROLE);
  assert.equal(result.publicFacts.port, HOST_PORT);
  assert.doesNotMatch(JSON.stringify(result.publicFacts), /a{64}/);
  assert.equal(result.resource.adminObserver.role, 'verify_admin');
  assert.equal(result.resource.runtime.role, VERIFY_RUNTIME_ROLE);
  const facts = sanitizePostgresResourcePublicFacts(result.resource);
  assert.equal(facts.database, 'offscreen_db_test');
});

test('createPostgresDockerResource refuses foreign run label at inspect', async () => {
  const plan = basePlan();
  const result = await createPostgresDockerResource({
    profile: 'single',
    run: buildFakeDocker({ wrongLabel: true }),
    plan,
    Client: FakePgClient,
    sleep: async () => {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'foreign-run-label');
});

test('createPostgresDockerResource refuses wrong session role', async () => {
  const plan = basePlan();
  const result = await createPostgresDockerResource({
    profile: 'single',
    run: buildFakeDocker(),
    plan,
    Client: WrongRoleFakePgClient,
    sleep: async () => {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'unexpected-role');
});

test('waitForPgIsReady surfaces readiness timeout', async () => {
  const nowValues = [0, 100, 200, 100_000];
  let i = 0;
  const result = await waitForPgIsReady({
    containerId: CONTAINER_ID,
    adminRole: 'verify_admin',
    database: 'offscreen_db_test',
    run: buildFakeDocker({ readinessStall: true }),
    deadlineMs: 50,
    now: () => nowValues[Math.min(i++, nowValues.length - 1)],
    sleep: async () => {},
  });
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'readiness-timeout');
});

test('assertPreStartContainerState refuses wildcard port binding', async () => {
  const plan = basePlan();
  const inspectPayload = containerInspectJson({ hostIp: '0.0.0.0' });
  const run = (command, args) => {
    if (command === 'docker' && args[0] === 'inspect') {
      return ok(JSON.stringify([inspectPayload]));
    }
    return ok(
      JSON.stringify([
        {
          Image: `sha256:${IMAGE_ID}`,
          Config: { Labels: { [VERIFY_RUN_LABEL]: RUN_ID } },
        },
      ]),
    );
  };
  const pre = await assertPreStartContainerState({
    containerId: CONTAINER_ID,
    plan,
    run,
  });
  assert.equal(pre.ok, false);
  assert.equal(pre.reason, 'port-not-loopback');
});

test('public facts omit credential material from runtime report', async () => {
  const plan = basePlan({
    credentials: {
      adminPassword: 'c0ffee'.repeat(10),
      runtimePassword: 'beef'.repeat(10),
    },
  });
  const result = await createPostgresDockerResource({
    profile: 'single',
    run: buildFakeDocker(),
    plan,
    Client: FakePgClient,
    sleep: async () => {},
  });
  assert.equal(result.ok, true);
  const serialized = JSON.stringify(result.publicFacts);
  assert.doesNotMatch(serialized, /c0ffee/);
  assert.doesNotMatch(serialized, /beefbeef/);
  assert.doesNotMatch(serialized, /password/i);
});

// ---- VER02-R02: requested configuration versus allocated binding

const fastNow = () => {
  let t = 1_000;
  return () => {
    t += 100;
    return t;
  };
};

async function create(run, extra = {}) {
  FakePgClient.instances.length = 0;
  return createPostgresDockerResource({
    profile: 'single',
    run,
    plan: basePlan(),
    Client: FakePgClient,
    sleep: async () => {},
    now: fastNow(),
    ...extra,
  });
}

test('a created container with the legitimate requested loopback binding and NO allocated port is admitted pre-start with a null port', async () => {
  const created = containerInspectJson({ status: 'created' });
  assert.deepEqual(
    created.NetworkSettings.Ports,
    {},
    'accurate fake: nothing is allocated before start',
  );
  assert.deepEqual(created.HostConfig.PortBindings, {
    '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }],
  });
  assert.deepEqual(assertLoopbackPortBinding(created), {
    ok: true,
    host: '127.0.0.1',
    port: null,
  });
  for (const status of ['created', 'exited']) {
    const run = buildFakeDocker({ initial: status });
    const pre = await assertPreStartContainerState({
      containerId: CONTAINER_ID,
      plan: basePlan(),
      run,
    });
    assert.deepEqual(
      [pre.ok, pre.running, pre.port, pre.host],
      [true, false, null, '127.0.0.1'],
      status,
    );
  }
});

test('successful start is followed by a re-inspect, the actual allocated binding and authenticated clients that are all closed', async () => {
  const run = buildFakeDocker();
  const result = await create(run);
  assert.equal(result.ok, true);
  assert.equal(result.resource.port, HOST_PORT);
  assert.equal(result.ownerReceipt.port, HOST_PORT);
  const calls = run.state.calls;
  const startAt = calls.indexOf('start');
  assert.ok(startAt > 0);
  assert.ok(
    calls.slice(startAt + 1).includes('inspect'),
    'inspected again after the start',
  );
  assert.ok(calls.indexOf('exec') > startAt);
  assert.ok(
    FakePgClient.instances.length >= 2,
    'admin and runtime sessions were opened',
  );
  assert.ok(
    FakePgClient.instances.every((c) => c.ended),
    'every opened client was closed',
  );
  assert.ok(
    FakePgClient.instances.every(
      (c) => c.config.port === HOST_PORT && c.config.host === '127.0.0.1',
    ),
    'clients use only the actual allocated binding',
  );
});

test('an unsafe REQUESTED binding refuses before docker start and before any PostgreSQL client', async () => {
  const port = (hostIp, hostPort = '') => ({
    '5432/tcp': [{ HostIp: hostIp, HostPort: hostPort }],
  });
  for (const [label, inspect, reason] of [
    ['wildcard ipv4', { requestedPorts: port('0.0.0.0') }, 'port-not-loopback'],
    ['empty host ip', { requestedPorts: port('') }, 'port-not-loopback'],
    [
      'localhost name',
      { requestedPorts: port('localhost') },
      'port-not-loopback',
    ],
    ['other ipv4', { requestedPorts: port('127.0.0.2') }, 'port-not-loopback'],
    ['ipv6 wildcard', { requestedPorts: port('::') }, 'port-ipv6-rejected'],
    ['ipv6 loopback', { requestedPorts: port('::1') }, 'port-ipv6-rejected'],
    [
      'fixed host port',
      { requestedPorts: port('127.0.0.1', '5432') },
      'port-not-dynamic',
    ],
    [
      'extra published port',
      {
        requestedPorts: {
          ...port('127.0.0.1'),
          '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }],
        },
      },
      'port-extra-published',
    ],
    [
      'two mappings',
      {
        requestedPorts: {
          '5432/tcp': [
            { HostIp: '127.0.0.1', HostPort: '' },
            { HostIp: '127.0.0.1', HostPort: '' },
          ],
        },
      },
      'port-binding-invalid',
    ],
    [
      'wrong container port',
      {
        requestedPorts: { '6379/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }] },
      },
      'port-binding-invalid',
    ],
    ['no request at all', { requestedPorts: {} }, 'port-binding-invalid'],
    ['null request', { requestedPorts: null }, 'port-binding-invalid'],
    [
      'malformed binding',
      { requestedPorts: { '5432/tcp': [null] } },
      'port-binding-invalid',
    ],
    ['publish all', { publishAllPorts: true }, 'port-publish-all'],
    ['host network', { networkMode: 'host' }, 'host-network-refused'],
  ]) {
    const run = buildFakeDocker({ inspect });
    const result = await create(run);
    assert.equal(result.ok, false, label);
    assert.equal(result.reason, reason, label);
    assert.ok(
      !run.state.calls.includes('start'),
      `${label}: refused before docker start`,
    );
    assert.equal(
      result.containerId,
      CONTAINER_ID,
      `${label}: created ID preserved`,
    );
    assert.equal(result.ownerReceipt.partial, true, label);
    assert.equal(
      FakePgClient.instances.length,
      0,
      `${label}: no client constructed`,
    );
  }
});

test('a missing, invalid or unsafe ALLOCATED binding after start refuses before any PostgreSQL client and keeps the exact container identity', async () => {
  const one = (o) => ({
    '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55432', ...o }],
  });
  for (const [label, afterStart, reason] of [
    ['no allocation', { allocatedPorts: {} }, 'port-binding-invalid'],
    [
      'null allocation',
      { allocatedPorts: { '5432/tcp': null } },
      'port-binding-invalid',
    ],
    [
      'empty list',
      { allocatedPorts: { '5432/tcp': [] } },
      'port-binding-invalid',
    ],
    [
      'two bindings',
      {
        allocatedPorts: {
          '5432/tcp': [
            { HostIp: '127.0.0.1', HostPort: '55432' },
            { HostIp: '127.0.0.1', HostPort: '55433' },
          ],
        },
      },
      'port-binding-invalid',
    ],
    [
      'wildcard host',
      { allocatedPorts: one({ HostIp: '0.0.0.0' }) },
      'port-not-loopback',
    ],
    [
      'ipv6 host',
      { allocatedPorts: one({ HostIp: '::' }) },
      'port-ipv6-rejected',
    ],
    [
      'extra published port',
      {
        allocatedPorts: {
          ...one(),
          '8080/tcp': [{ HostIp: '127.0.0.1', HostPort: '8080' }],
        },
      },
      'port-extra-published',
    ],
    [
      'port zero',
      { allocatedPorts: one({ HostPort: '0' }) },
      'port-unavailable',
    ],
    [
      'port too large',
      { allocatedPorts: one({ HostPort: '65536' }) },
      'port-unavailable',
    ],
    [
      'leading zero',
      { allocatedPorts: one({ HostPort: '05432' }) },
      'port-unavailable',
    ],
    [
      'signed',
      { allocatedPorts: one({ HostPort: '+5432' }) },
      'port-unavailable',
    ],
    [
      'hex',
      { allocatedPorts: one({ HostPort: '0x1538' }) },
      'port-unavailable',
    ],
    [
      'trailing text',
      { allocatedPorts: one({ HostPort: '5432abc' }) },
      'port-unavailable',
    ],
    [
      'whitespace',
      { allocatedPorts: one({ HostPort: ' 5432' }) },
      'port-unavailable',
    ],
    [
      'numeric type',
      {
        allocatedPorts: {
          '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: 5432 }],
        },
      },
      'port-unavailable',
    ],
    [
      'empty port',
      { allocatedPorts: one({ HostPort: '' }) },
      'port-unavailable',
    ],
  ]) {
    const run = buildFakeDocker({ afterStart });
    const result = await create(run);
    assert.equal(result.ok, false, label);
    assert.equal(result.reason, reason, label);
    assert.equal(
      result.containerId,
      CONTAINER_ID,
      `${label}: exact identity preserved for cleanup`,
    );
    assert.equal(result.ownerReceipt.partial, true, label);
    assert.equal(result.ownerReceipt.port, null, label);
    assert.equal(
      FakePgClient.instances.length,
      0,
      `${label}: no client constructed`,
    );
    assert.ok(
      !run.state.calls.includes('exec'),
      `${label}: not even readiness ran`,
    );
  }
});

test('a container that is not running after start refuses before any client', async () => {
  const run = buildFakeDocker();
  const original = run.bind(null);
  const wrapped = (command, args) => {
    const r = original(command, args);
    if (args[0] === 'start') run.state.status = 'exited';
    return r;
  };
  wrapped.state = run.state;
  const result = await create(wrapped);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'container-not-running');
  assert.equal(result.containerId, CONTAINER_ID);
  assert.equal(FakePgClient.instances.length, 0);
});

test('reconciled created and exited containers are validated pre-start, started once and resolved after start', async () => {
  for (const initial of ['created', 'exited']) {
    const run = buildFakeDocker({ initial });
    const result = await create(run, {
      reconcile: { containerId: CONTAINER_ID },
    });
    assert.equal(result.ok, true, initial);
    assert.equal(
      run.state.calls.filter((c) => c === 'start').length,
      1,
      initial,
    );
    assert.equal(
      run.state.calls.includes('create'),
      false,
      'reconcile never creates',
    );
    assert.equal(result.resource.port, HOST_PORT, initial);
  }
  const unsafe = buildFakeDocker({
    initial: 'exited',
    inspect: { hostIp: '0.0.0.0' },
  });
  const refused = await create(unsafe, {
    reconcile: { containerId: CONTAINER_ID },
  });
  assert.equal(refused.reason, 'port-not-loopback');
  assert.ok(!unsafe.state.calls.includes('start'));
});

test('a reconciled already-running container is validated against its real allocated binding and is not started again', async () => {
  const run = buildFakeDocker({ initial: 'running' });
  const result = await create(run, {
    reconcile: { containerId: CONTAINER_ID },
  });
  assert.equal(result.ok, true);
  assert.equal(result.resource.port, HOST_PORT);
  assert.ok(!run.state.calls.includes('start'));
  const bad = buildFakeDocker({
    initial: 'running',
    inspect: { allocatedPorts: {} },
  });
  const refused = await create(bad, {
    reconcile: { containerId: CONTAINER_ID },
  });
  assert.equal(refused.ok, false);
  assert.equal(refused.reason, 'port-binding-invalid');
  assert.ok(!bad.state.calls.includes('start'));
  assert.equal(FakePgClient.instances.length, 0);
});

test('requested and allocated validators are strict and independent', () => {
  assert.equal(
    assertRequestedLoopbackPortBinding(
      containerInspectJson({ status: 'running' }),
    ).ok,
    true,
    'requested is valid in every state',
  );
  const running = containerInspectJson({ status: 'running' });
  assert.deepEqual(assertAllocatedLoopbackPortBinding(running), {
    ok: true,
    host: '127.0.0.1',
    port: HOST_PORT,
  });
  assert.equal(
    assertAllocatedLoopbackPortBinding(
      containerInspectJson({ status: 'created' }),
    ).reason,
    'port-binding-invalid',
  );
  assert.equal(
    assertAllocatedLoopbackPortBinding({}).reason,
    'port-binding-invalid',
  );
  assert.equal(
    assertRequestedLoopbackPortBinding({}).reason,
    'port-binding-invalid',
  );
  assert.deepEqual(
    assertLoopbackPortBinding(
      containerInspectJson({ status: 'running', hostPort: 65535 }),
    ),
    { ok: true, host: '127.0.0.1', port: 65535 },
  );
  assert.equal(
    assertLoopbackPortBinding(
      containerInspectJson({ status: 'running', allocatedPorts: {} }),
    ).reason,
    'port-binding-invalid',
  );
});

test('foreign identity and credential redaction are preserved through the new lifecycle', async () => {
  const run = buildFakeDocker({ wrongLabel: true });
  const foreign = await create(run);
  assert.equal(foreign.reason, 'foreign-run-label');
  assert.ok(!run.state.calls.includes('start'));
  const ok1 = await create(buildFakeDocker());
  assert.doesNotMatch(
    JSON.stringify([ok1.publicFacts, ok1.ownerReceipt]),
    /a{64}|b{64}|password/i,
  );
  const failed = await create(
    buildFakeDocker({ afterStart: { allocatedPorts: {} } }),
  );
  assert.doesNotMatch(JSON.stringify(failed), /a{64}|b{64}|password/i);
});
