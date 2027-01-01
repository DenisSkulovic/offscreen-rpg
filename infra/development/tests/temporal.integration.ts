// Specification tests of the web page of a checkout's Temporal (infra/development/REQUIREMENTS.md),
// on a disposable copy of the service. Needs Docker with the pinned images.
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { DisposableGroup } from './disposable-group.fixture.ts';
import { freePort } from './free-port.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

let group: DisposableGroup;
let port: string;

/** The status of a request to the page that names this host; `fetch` does not let a caller name one. */
const statusFor = (host: string, path: string): Promise<number> =>
  new Promise((resolve, reject) => {
    request(
      {
        host: '127.0.0.1',
        port,
        path,
        headers: { host },
        timeout: 10_000,
      },
      (response) => {
        response.resume();
        resolve(response.statusCode ?? 0);
      },
    )
      .on('timeout', function timedOut(this: { destroy: () => void }) {
        this.destroy();
      })
      .on('error', reject)
      .end();
  });

const served = () =>
  vi.waitFor(
    async () => {
      assert.equal(
        await statusFor(`127.0.0.1:${port}`, '/api/v1/namespaces'),
        200,
      );
    },
    { timeout: 60_000, interval: 500 },
  );

beforeAll(async () => {
  port = await freePort();
  group = new DisposableGroup({
    name: 'tmp-spec',
    composeFile: 'compose.temporal.yaml',
    folders: ['infra/development/temporal-relay.cfg'],
    ports: {
      TEMPORAL_PORT: await freePort(),
      TEMPORAL_UI_PORT: port,
    },
    files: {},
  });
  await group.compose('up', '--detach', '--wait', '--pull', 'missing');
  await served();
});

afterAll(() => group.remove());

test.each(['/', '/api/v1/namespaces'])(
  'DEV-88 a request for a foreign host is refused: %s',
  async (path) => {
    assert.equal(await statusFor(`foreign.example:${port}`, path), 403);
  },
);

test.each(['127.0.0.1', 'localhost'])(
  'DEV-88 the page is served to this computer as %s',
  async (host) => {
    assert.equal(await statusFor(`${host}:${port}`, '/'), 200);
  },
);

test('DEV-89 the server does not take over the end of a Worker’s waiting requests', async () => {
  const described = await group.compose(
    ...['exec', '-T', 'temporal', 'temporal', 'operator', 'namespace'],
    ...['list', '--output', 'json'],
  );
  assert.match(described, /"workerHeartbeats": *true/);
  assert.doesNotMatch(described, /"workerPollCompleteOnShutdown": *true/);
});

test('DEV-3 the page is served again after a restart', async () => {
  await group.compose('restart');
  await served();
});
