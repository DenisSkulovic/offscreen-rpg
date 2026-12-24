// Specification suite of the development Phoenix service (infra/platform/observability/phoenix/
// REQUIREMENTS.md). Starts a disposable copy of the service (its own Compose project, port and volume,
// from a copy of its files), sends a record through the real metadata tracer and reads it back through
// Phoenix's REST API. Needs Docker with the pinned images and a built @offscreen/observability. It
// removes only its own project.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));
const PHOENIX = join(ROOT, 'infra/development/phoenix.mjs');
const { startAgentTracing } = await import(
  join(
    ROOT,
    'packages/foundation/observability/dist/src/agent-tracing/agent-tracing.module.js',
  )
);
const PROJECT = `phx-spec-${randomBytes(4).toString('hex')}`;
const PASSWORD = `Init-${randomBytes(24).toString('base64url')}`;
const TRACE_PROJECT = 'spec-project';
const attempt = randomUUID();

let copy;
let port;
let key;

async function freePort() {
  const server = net.createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port: free } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return free;
}

function compose(...args) {
  // Relative paths, resolved by Compose from the copy (also for a Docker CLI outside Linux, under WSL).
  return run(
    'docker',
    [
      'compose',
      '--project-name',
      PROJECT,
      '--env-file',
      'ports.env',
      '--file',
      'compose.phoenix.yaml',
      ...args,
    ],
    { cwd: copy, timeout: 240_000 },
  );
}

async function phoenix(
  path,
  { key: bearer, method = 'GET', body, cookie } = {},
) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`, {
    method,
    headers: {
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
      ...(cookie ? { cookie } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(10_000),
  });
  return response;
}

/** What a developer does in the interface: sign in as the administrator and create a system key. */
async function createSystemKey() {
  const login = await phoenix('/auth/login', {
    method: 'POST',
    body: { email: 'admin@localhost', password: PASSWORD },
  });
  assert.equal(login.status, 204);
  const cookie = login.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .join('; ');
  const created = await phoenix('/graphql', {
    method: 'POST',
    cookie,
    body: {
      query: 'mutation { createSystemApiKey(input: {name: "spec"}) { jwt } }',
    },
  });
  return (await created.json()).data.createSystemApiKey.jwt;
}

async function ready() {
  const { stdout } = await run(
    process.execPath,
    [PHOENIX, 'ready', String(port)],
    { timeout: 200_000 },
  );
  return stdout;
}

async function accepts(apiKey) {
  try {
    await run(process.execPath, [PHOENIX, 'accepts', String(port)], {
      timeout: 30_000,
      env: { ...process.env, PHOENIX_API_KEY: apiKey },
    });
    return true;
  } catch {
    return false;
  }
}

async function spans() {
  const response = await phoenix(
    `/v1/projects/${TRACE_PROJECT}/spans?limit=100`,
    { key },
  );
  return response.status === 200 ? (await response.json()).data : [];
}

before(
  async () => {
    copy = mkdtempSync(join(tmpdir(), 'phx-spec-'));
    cpSync(
      join(ROOT, 'compose.phoenix.yaml'),
      join(copy, 'compose.phoenix.yaml'),
    );
    for (const dir of [
      'infra/platform/observability/phoenix',
      'infra/development',
    ]) {
      if (existsSync(join(ROOT, dir)))
        cpSync(join(ROOT, dir), join(copy, dir), { recursive: true });
    }
    port = await freePort();
    writeFileSync(join(copy, 'ports.env'), `PHOENIX_PORT=${port}\n`, {
      mode: 0o600,
    });
    writeFileSync(
      join(copy, '.env.phoenix'),
      `PHOENIX_SECRET=${randomBytes(24).toString('hex')}a1\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=${PASSWORD}\n`,
      { mode: 0o600 },
    );
    await compose('up', '--detach', '--pull', 'missing');
    assert.equal(await ready(), 'ready\n');
    key = await createSystemKey();
    const tracing = startAgentTracing({
      endpoint: `http://127.0.0.1:${port}/v1/traces`,
      apiKey: key,
      serviceName: 'game-worker',
      projectName: TRACE_PROJECT,
      vocabulary: {
        'story.bind': {
          kind: 'CHAIN',
          attributes: { attempt_id: { type: 'uuid' } },
        },
      },
    });
    const now = Date.now();
    tracing.record({
      name: 'story.bind',
      startedAtMs: now - 5,
      endedAtMs: now,
      failed: false,
      attributes: { attempt_id: attempt },
    });
    await tracing.shutdown();
  },
  { timeout: 420_000 },
);

after(
  async () => {
    if (copy) {
      await compose('down', '--volumes', '--timeout', '5').catch(() => {
        void 0;
      });
      rmSync(copy, { recursive: true, force: true });
    }
  },
  { timeout: 120_000 },
);

test('OBP-1 only the relay publishes a port, on loopback, and Phoenix has no route outside the service', async () => {
  const { stdout } = await compose('ps', '--format', 'json');
  const members = stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line));
  const published = members.flatMap(({ Service, Publishers }) =>
    (Publishers ?? [])
      .filter((entry) => entry.PublishedPort)
      .map((entry) => [Service, entry.URL, entry.PublishedPort]),
  );
  assert.deepEqual(published, [['haproxy', '127.0.0.1', port]]);
  const id = members.find(({ Service }) => Service === 'phoenix').ID;
  const { stdout: networks } = await run('docker', [
    'inspect',
    '--format',
    '{{json .NetworkSettings.Networks}}',
    id,
  ]);
  const names = Object.keys(JSON.parse(networks));
  assert.equal(names.length, 1);
  const { stdout: internal } = await run('docker', [
    'network',
    'inspect',
    '--format',
    '{{.Internal}}',
    names[0],
  ]);
  assert.equal(internal.trim(), 'true');
});

test('OBP-2 the API and trace ingest need a key, and the administrator signs in with the generated password', async () => {
  assert.equal((await phoenix('/v1/projects')).status, 401);
  assert.equal((await phoenix('/v1/projects', { key: `x${key}` })).status, 401);
  assert.equal(
    (await phoenix('/v1/traces', { method: 'POST', body: {} })).status,
    401,
  );
  assert.equal((await phoenix('/v1/projects', { key })).status, 200);
  const wrong = await phoenix('/auth/login', {
    method: 'POST',
    body: { email: 'admin@localhost', password: 'wrong' },
  });
  assert.notEqual(wrong.status, 204);
});

test('OBP-11 the launcher check accepts the key Phoenix issued and refuses any other', async () => {
  assert.equal(await accepts(key), true);
  assert.equal(await accepts(`x${key}`), false);
});

test('OBP-11 a record of the real tracer reaches Phoenix in its project', async () => {
  let found = [];
  for (let i = 0; i < 20 && found.length === 0; i += 1) {
    found = (await spans()).filter(
      (span) => span.attributes.attempt_id === attempt,
    );
    if (found.length === 0)
      await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  assert.equal(found.length, 1);
  assert.equal(found[0].name, 'story.bind');
  assert.equal(found[0].span_kind, 'CHAIN');
});

test('OBP-5 OBP-14 Phoenix runs with a retention, and both members under a memory ceiling', async () => {
  const { stdout } = await compose('ps', '--quiet');
  const ids = stdout.trim().split('\n');
  assert.equal(ids.length, 2);
  const { stdout: limits } = await run('docker', [
    'inspect',
    '--format',
    '{{.HostConfig.Memory}}',
    ...ids,
  ]);
  for (const limit of limits.trim().split('\n')) assert.ok(Number(limit) > 0);
  const { stdout: env } = await run('docker', [
    'inspect',
    '--format',
    '{{json .Config.Env}}',
    ...ids,
  ]);
  assert.match(env, /PHOENIX_DEFAULT_RETENTION_POLICY_DAYS=[1-9]/);
});

test(
  'OBP-4 OBP-9 a restart keeps the traces and the API key, and waits until Phoenix answers',
  { timeout: 300_000 },
  async () => {
    await compose('restart');
    assert.equal(await ready(), 'ready\n');
    assert.equal(
      await accepts(key),
      true,
      'the key was lost across the restart',
    );
    assert.equal(
      (await spans()).filter((span) => span.attributes.attempt_id === attempt)
        .length,
      1,
      'the trace was lost',
    );
  },
);
