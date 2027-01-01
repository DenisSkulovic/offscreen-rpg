// Specification tests of the web page of a checkout's Temporal (infra/development/REQUIREMENTS.md),
// on disposable copies of the service. Needs Docker with the pinned images.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, test, vi } from 'vitest';
import { DisposableGroup } from './disposable-group.fixture.ts';
import { freePort } from './free-port.ts';

vi.setConfig({ testTimeout: 90_000, hookTimeout: 420_000 });

const COMPOSE_FILE = 'compose.temporal.yaml';
const RELAY = 'infra/development/temporal-relay.cfg';

let group: DisposableGroup;
let port: string;
let grpcPort: string;

const copyOfTheService = async () => {
  grpcPort = await freePort();
  port = await freePort();
  return new DisposableGroup({
    name: 'tmp-spec',
    composeFile: COMPOSE_FILE,
    folders: [RELAY],
    ports: { TEMPORAL_PORT: grpcPort, TEMPORAL_UI_PORT: port },
    files: {},
  });
};

/** Changes one file of the copy. */
const editCopy = (path: string, change: (text: string) => string) => {
  group.write(path, change(readFileSync(join(group.folder, path), 'utf8')));
};

/** The status of the answer to exactly these bytes, which an HTTP client would not all send. */
const statusOfBytes = (head: readonly string[]): Promise<number> =>
  new Promise((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: Number(port) });
    let received = '';
    socket.setTimeout(10_000, () => socket.destroy(new Error('no answer')));
    socket.on('error', reject);
    socket.on('data', (chunk) => {
      received += chunk.toString('latin1');
      const status = /^HTTP\/1\.[01] (\d{3})/.exec(received)?.[1];
      if (status !== undefined) {
        socket.destroy();
        resolve(Number(status));
      }
    });
    socket.on('close', () => {
      resolve(0);
    });
    socket.write([...head, 'Connection: close', '', ''].join('\r\n'));
  });

const statusFor = (host: string, path = '/'): Promise<number> =>
  statusOfBytes([`GET ${path} HTTP/1.1`, `Host: ${host}`]);

const served = () =>
  vi.waitFor(
    async () => {
      assert.equal(await statusFor('127.0.0.1', '/api/v1/namespaces'), 200);
    },
    { timeout: 60_000, interval: 500 },
  );

beforeAll(async () => {
  group = await copyOfTheService();
  await group.compose('up', '--detach', '--wait', '--pull', 'missing');
  await served();
});

afterAll(() => group.remove());

test.each(['/', '/api/v1/namespaces', '/healthz'])(
  'DEV-88 a request for a foreign host is refused: %s',
  async (path) => {
    assert.equal(await statusFor(`foreign.example:${port}`, path), 403);
  },
);

test.each([
  'foreign.example',
  'localhost.foreign.example',
  '127.0.0.1.foreign.example',
  'localhost.',
  'localhost:',
  '[::1]',
  '',
])('DEV-88 a request is refused whose host is "%s"', async (host) => {
  assert.equal(await statusFor(host), 403);
});

// The relay may already refuse such a request as malformed, with 400.
test.each<[string, string[]]>([
  [
    'two hosts, the foreign one last',
    ['GET / HTTP/1.1', 'Host: localhost', 'Host: foreign.example'],
  ],
  [
    'two hosts, the foreign one first',
    ['GET / HTTP/1.1', 'Host: foreign.example', 'Host: localhost'],
  ],
  [
    'a foreign host listed before a local one',
    ['GET / HTTP/1.1', 'Host: foreign.example,localhost'],
  ],
  [
    'a foreign host listed after a local one',
    ['GET / HTTP/1.1', 'Host: localhost,foreign.example'],
  ],
  [
    'the same foreign host twice',
    ['GET / HTTP/1.1', 'Host: foreign.example', 'Host: foreign.example'],
  ],
  ['no host', ['GET / HTTP/1.1']],
  ['no host, as HTTP/1.0', ['GET / HTTP/1.0']],
  [
    'a foreign target beside a local host',
    ['GET http://foreign.example/ HTTP/1.1', 'Host: localhost'],
  ],
  [
    'a local target beside a foreign host',
    ['GET http://localhost/ HTTP/1.1', 'Host: foreign.example'],
  ],
])('DEV-88 a request is refused that has %s', async (_, head) => {
  assert.ok([400, 403].includes(await statusOfBytes(head)));
});

test.each(['127.0.0.1', 'localhost', 'LOCALHOST'])(
  'DEV-88 the page is served to this computer as %s, with a port or without',
  async (host) => {
    assert.equal(await statusFor(host), 200);
    assert.equal(await statusFor(`${host}:${port}`), 200);
    assert.equal(await statusFor(`${host}:1`), 200);
  },
);

test('DEV-88 every request on one connection is judged, not the first alone', async () => {
  const answers = await new Promise<string>((resolve, reject) => {
    const socket = connect({ host: '127.0.0.1', port: Number(port) });
    let received = '';
    socket.setTimeout(10_000, () => socket.destroy(new Error('no answer')));
    socket.on('error', reject);
    socket.on('data', (chunk) => (received += chunk.toString('latin1')));
    socket.on('close', () => {
      resolve(received);
    });
    socket.write(
      'GET /healthz HTTP/1.1\r\nHost: localhost\r\n\r\n' +
        'GET /healthz HTTP/1.1\r\nHost: foreign.example\r\nConnection: close\r\n\r\n',
    );
  });
  assert.deepEqual(answers.match(/HTTP\/1\.1 \d{3}/g), [
    'HTTP/1.1 200',
    'HTTP/1.1 403',
  ]);
});

test('DEV-88 a page of another site cannot read an answer or write', async () => {
  const answer = await new Promise<{ status: number; allowed: unknown }>(
    (resolve, reject) => {
      request(
        {
          host: '127.0.0.1',
          port,
          method: 'POST',
          path: '/api/v1/namespaces/default/workflows/spec',
          headers: {
            origin: 'https://foreign.example',
            'content-type': 'text/plain',
          },
          timeout: 10_000,
        },
        (response) => {
          response.resume();
          resolve({
            status: response.statusCode ?? 0,
            allowed: response.headers['access-control-allow-origin'],
          });
        },
      )
        .on('error', reject)
        .end('{}');
    },
  );
  assert.deepEqual(answer, { status: 400, allowed: undefined });
});

test('DEV-6 the server publishes the port of its page and of its service alone', async () => {
  const published = await group.publishedPorts();
  assert.deepEqual(
    published.map((entry) => entry.slice(0, 3)).sort(),
    [
      ['temporal', '127.0.0.1', grpcPort],
      ['temporal', '127.0.0.1', port],
    ].sort(),
  );
});

test('DEV-3 the page is served again after a restart', async () => {
  await group.compose('restart');
  await served();
});

// Last: it breaks the relay of the copy that the other cases use.
test('DEV-3 a relay through which the page does not answer is not ready', async () => {
  // The relay now hands on to a port where nothing listens.
  editCopy(RELAY, (text) => text.replace(':8234', ':8299'));
  // The same health check, which gives up after seconds instead of almost two minutes.
  editCopy(COMPOSE_FILE, (text) => {
    const [server, relay] = text.split('  temporal-relay:\n');
    const quick = relay
      ?.replace('interval: 5s', 'interval: 1s')
      .replace('retries: 20', 'retries: 3')
      .replace('start_period: 10s', 'start_period: 0s');
    return [server, quick].join('  temporal-relay:\n');
  });
  await assert.rejects(
    group.compose(
      ...['up', '--detach', '--wait', '--no-deps'],
      ...['--force-recreate', 'temporal-relay'],
    ),
    /temporal-relay-1 is unhealthy/,
  );
});
