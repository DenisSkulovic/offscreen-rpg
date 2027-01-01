// What `pnpm dev:status` says about the pages and readiness addresses of a checkout.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { onTestFinished, test } from 'vitest';
import { setupService } from '../config/services.ts';
import { createLauncher } from './launcher.fixture.ts';
import { freePort } from './free-port.ts';

/** Answers every request on a free port with this status until the test ends. */
async function servePage(status: number): Promise<string> {
  const port = await freePort();
  const server = createServer((_, response) => {
    response.statusCode = status;
    response.end();
  });
  onTestFinished(() => {
    server.close();
  });
  await new Promise<void>((resolve) => {
    server.listen(Number(port), '127.0.0.1', resolve);
  });
  return port;
}

test('DEV-86 status lists each page and readiness address, also of what is not set up', async () => {
  const launcher = await createLauncher();
  const { stdout } = await launcher.succeeds(['status']);
  const pages = stdout.trim().split('\n\n')[1] ?? '';
  assert.deepEqual(
    pages.split('\n').map((line) => line.split(/ {2,}/)[0]),
    [
      'Storyhand',
      'Control',
      'API description',
      'Grafana',
      'Temporal',
      'RabbitMQ',
      'Phoenix',
      'API readiness',
      'Worker readiness',
    ],
  );
  assert.match(pages, /^Control +not set up$/m);
  assert.match(pages, /^Grafana +not set up$/m);
  assert.match(pages, /^Worker readiness +not set up$/m);
});

test.each([
  [200, 'up'],
  [503, 'not healthy'],
])(
  'DEV-86 an address that answers %i is %s, over the certificate of the checkout too',
  async (status, word) => {
    const launcher = await createLauncher();
    const ui = await servePage(status);
    setupService(launcher.tree, 'temporal', await freePort(), ui);
    await launcher.serveApi(status);
    const { stdout } = await launcher.succeeds(['status']);
    assert.match(
      stdout,
      new RegExp(`^Temporal +${word} +http://127\\.0\\.0\\.1:${ui}/`, 'm'),
    );
    assert.match(
      stdout,
      new RegExp(
        `^API readiness +${word} +https://127\\.0\\.0\\.1:${launcher.apiPort}/healthz/ready`,
        'm',
      ),
    );
  },
);

test('DEV-86 DEV-87 an address where nothing answers is offline, and the login names its file without the password', async () => {
  const launcher = await createLauncher();
  const grafana = await freePort();
  setupService(launcher.tree, 'observability', await freePort(), grafana);
  const { stdout } = await launcher.succeeds(['status']);
  assert.match(
    stdout,
    new RegExp(
      `^Grafana +offline +http://127\\.0\\.0\\.1:${grafana}/ +login admin, password in \\.env\\.observability\\.grafana$`,
      'm',
    ),
  );
  const password = /PASSWORD=(.+)/.exec(
    launcher.read('.env.observability.grafana'),
  )?.[1];
  assert.ok(password);
  assert.ok(!stdout.includes(password));
});
