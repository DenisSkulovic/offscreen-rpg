// Specification tests of the development Phoenix service (infra/platform/observability/phoenix/
// REQUIREMENTS.md) on a disposable copy of it: a record of the real metadata tracer is read back through
// Phoenix's REST API. Needs Docker with the pinned images and a built @offscreen/observability.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { join } from 'node:path';
import process from 'node:process';
import { startAgentTracing } from '@offscreen/observability/agent-tracing';
import { afterAll, beforeAll, describe, test, vi } from 'vitest';
import { z } from 'zod';
import { DisposableGroup, ROOT, run } from './disposable-group.fixture.ts';
import { freePort } from './free-port.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

const PHOENIX = join(ROOT, 'infra/development/phoenix.ts');

const PASSWORD = `Init-${randomBytes(24).toString('base64url')}`;

const TRACE_PROJECT = 'spec-project';

const Spans = z.object({
  data: z.array(
    z.object({
      name: z.string(),
      span_kind: z.string(),
      parent_id: z.string().nullish(),
      context: z.object({ trace_id: z.string(), span_id: z.string() }),
      attributes: z.record(z.string(), z.unknown()),
    }),
  ),
});

const attempt = randomUUID();

let group: DisposableGroup;
let port: string;
let key: string;

const phoenix = (
  path: string,
  { headers, body }: { headers?: Record<string, string>; body?: object } = {},
): Promise<Response> =>
  fetch(`http://127.0.0.1:${port}${path}`, {
    headers: { 'content-type': 'application/json', ...headers },
    ...(body && { method: 'POST', body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  });

const bearer = (apiKey: string) => ({ authorization: `Bearer ${apiKey}` });

const signIn = (password: string): Promise<Response> =>
  phoenix('/auth/login', { body: { email: 'admin@localhost', password } });

/** What a developer does in the interface: sign in as the administrator and create a system key. */
async function createSystemKey(): Promise<string> {
  const login = await signIn(PASSWORD);
  assert.equal(login.status, 204);
  const cookie = login.headers
    .getSetCookie()
    .map((entry) => entry.split(';')[0])
    .join('; ');
  const created = await phoenix('/graphql', {
    headers: { cookie },
    body: {
      query: 'mutation { createSystemApiKey(input: {name: "spec"}) { jwt } }',
    },
  });
  return z
    .object({
      data: z.object({ createSystemApiKey: z.object({ jwt: z.string() }) }),
    })
    .parse(await created.json()).data.createSystemApiKey.jwt;
}

/** What the launcher runs before it says that Phoenix is up. */
async function waitUntilReady(): Promise<void> {
  const { stdout } = await run(process.execPath, [PHOENIX, 'ready', port]);
  assert.equal(stdout, 'ready\n');
}

/** What the launcher runs before it gives the Worker the key. */
const launcherCheck = (apiKey: string) =>
  run(process.execPath, [PHOENIX, 'accepts', port], {
    env: { PHOENIX_API_KEY: apiKey },
  });

/** The spans of the attempt that Phoenix holds, once there are any. */
const recordedSpans = () =>
  vi.waitFor(
    async () => {
      const response = await phoenix(
        `/v1/projects/${TRACE_PROJECT}/spans?limit=100`,
        { headers: bearer(key) },
      );
      assert.equal(response.status, 200);
      const { data } = Spans.parse(await response.json());
      const found = data.filter(
        ({ attributes }) => attributes.attempt_id === attempt,
      );
      assert.equal(found.length, 3, 'the record did not arrive whole');
      return found;
    },
    { timeout: 30_000, interval: 500 },
  );

beforeAll(async () => {
  port = await freePort();
  group = new DisposableGroup({
    name: 'phx-spec',
    composeFile: 'compose.phoenix.yaml',
    folders: ['infra/platform/observability/phoenix'],
    ports: { PHOENIX_PORT: port },
    files: {
      '.env.phoenix': `PHOENIX_SECRET=${randomBytes(24).toString('hex')}a1\nPHOENIX_DEFAULT_ADMIN_INITIAL_PASSWORD=${PASSWORD}\n`,
    },
  });
  await group.up();
  await waitUntilReady();
  key = await createSystemKey();
  const tracing = startAgentTracing({
    endpoint: `http://127.0.0.1:${port}/v1/traces`,
    apiKey: key,
    serviceName: 'game-worker',
    projectName: TRACE_PROJECT,
    vocabulary: {
      'storyteller attempt': {
        kind: 'AGENT',
        attributes: { attempt_id: { type: 'uuid' } },
      },
      'model call': {
        kind: 'LLM',
        attributes: { attempt_id: { type: 'uuid' } },
      },
      'tool call': {
        kind: 'TOOL',
        attributes: { attempt_id: { type: 'uuid' } },
      },
    },
  });
  assert.ok(tracing);
  const now = Date.now();
  const step = (name: string) => ({
    name,
    startedAtMs: now - 5,
    endedAtMs: now,
    failed: false,
    attributes: { attempt_id: attempt },
  });
  tracing.record({
    ...step('storyteller attempt'),
    children: [step('model call'), step('tool call')],
  });
  await tracing.shutdown();
});

afterAll(() => group.remove());

test('OBP-1 only the relay publishes a port, on loopback', async () => {
  const published = await group.publishedPorts();
  assert.deepEqual(
    published.map((entry) => entry.slice(0, 3)),
    [['haproxy', '127.0.0.1', port]],
  );
});

test('OBP-1 Phoenix has no route outside the service', async () => {
  const members = await group.members();
  const id = members.find(({ Service }) => Service === 'phoenix')?.ID ?? '';
  const { stdout: networks } = await run('docker', [
    ...['inspect', '--format'],
    '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}\n{{end}}',
    id,
  ]);
  const names = networks.trim().split('\n');
  assert.equal(names.length, 1);
  const { stdout: internal } = await run('docker', [
    ...['network', 'inspect', '--format', '{{.Internal}}'],
    ...names,
  ]);
  assert.equal(internal.trim(), 'true');
});

test('OBP-2 the API and trace ingest need a key', async () => {
  const statusOf = async (...request: Parameters<typeof phoenix>) =>
    (await phoenix(...request)).status;
  assert.equal(await statusOf('/v1/projects'), 401);
  const headers = bearer(`x${key}`);
  assert.equal(await statusOf('/v1/projects', { headers }), 401);
  assert.equal(await statusOf('/v1/traces', { body: {} }), 401);
  assert.equal(await statusOf('/v1/projects', { headers: bearer(key) }), 200);
});

test('OBP-2 the administrator signs in with the generated password alone', async () => {
  assert.notEqual((await signIn('wrong')).status, 204);
  assert.equal((await signIn(PASSWORD)).status, 204);
});

test('OBP-11 the launcher check accepts the key Phoenix issued', async () => {
  await launcherCheck(key);
});

test('OBP-11 the launcher check refuses any other key', async () => {
  await assert.rejects(launcherCheck(`x${key}`), { stdout: 'refused\n' });
});

test('OBP-19 a record of the real tracer reaches Phoenix in its project', async () => {
  const found = await recordedSpans();
  assert.deepEqual(
    found.map(({ name, span_kind: kind }) => [name, kind]).toSorted(),
    [
      ['model call', 'LLM'],
      ['storyteller attempt', 'AGENT'],
      ['tool call', 'TOOL'],
    ],
  );
});

test('OBP-25 the steps of an attempt are read back under it, in one trace', async () => {
  const found = await recordedSpans();
  const [parent] = found.filter(({ span_kind: kind }) => kind === 'AGENT');
  assert.ok(parent !== undefined);
  assert.ok(!parent.parent_id);
  for (const { name, parent_id: under, context } of found) {
    assert.equal(context.trace_id, parent.context.trace_id);
    if (name !== parent.name) {
      assert.equal(under, parent.context.span_id, name);
    }
  }
});

test.todo(
  'OBP-21 an evaluation run is shown as an experiment on its dataset, trial by trial',
);

test.todo('OBP-24 two experiments on one dataset are shown beside each other');

test.todo(
  'OBP-22 a trial holds the full text that the agent read and wrote, also without its trace',
);

test.todo(
  'OBP-23 a dataset, an experiment and its marks are kept after the traces of their age are deleted',
);

test('OBP-5 Phoenix runs with a retention', async () => {
  const environment = await group.inspect('{{json .Config.Env}}');
  assert.match(
    environment.join('\n'),
    /PHOENIX_DEFAULT_RETENTION_POLICY_DAYS=[1-9]/,
  );
});

test('DEV-4 both members run under a memory ceiling', async () => {
  await group.assertMemoryCeilings(2);
});

describe('DEV-3 DEV-14 a restart waits until Phoenix answers', () => {
  beforeAll(async () => {
    await recordedSpans();
    await group.compose('restart');
    await waitUntilReady();
  });

  test('and keeps the API key', async () => {
    await launcherCheck(key);
  });

  test('and keeps the traces', async () => {
    assert.equal((await recordedSpans()).length, 3);
  });
});
