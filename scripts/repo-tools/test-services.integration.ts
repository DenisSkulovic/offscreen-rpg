// `test-services.sh` names the services it started (engineering environment: they are named only when
// all of them can be reached). Docker is a stand-in; the shell and the ports it connects to are real.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { expect, onTestFinished, test } from 'vitest';

const SCRIPT = join(import.meta.dirname, '../test-services.sh');

/** Starts the services with a Docker that tells each port of `forgets` once, and never again. */
async function started({ forgets = 'none' } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'test-services-'));
  const server = createServer((socket) => socket.destroy()).listen(
    0,
    '127.0.0.1',
  );
  onTestFinished(() => {
    server.close();
    rmSync(dir, { recursive: true, force: true });
  });
  await once(server, 'listening');
  const address = server.address();
  assert(address !== null && typeof address === 'object');
  const { port } = address;
  const executable = (file: string, body: string) => {
    writeFileSync(join(dir, file), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  executable(
    'docker',
    `case "$1 $2" in
       'cp -') cat >/dev/null ;;
       'port '*-${forgets})
         [ ! -e "${dir}/told-$3" ] || { echo 'connection lost' >&2; exit 1; }
         touch "${dir}/told-$3" ;;
     esac
     [ "$1" != port ] || echo '127.0.0.1:${String(port)}'`,
  );
  // The Temporal CLI that an earlier start left, taken for the pinned one.
  executable('sha256sum', 'exit 0');
  const cache = join(dir, 'storyhand-test');
  mkdirSync(cache);
  executable('storyhand-test/temporal-1.10.1', 'exit 0');

  const run = spawnSync('sh', [SCRIPT, 'start', 'stand-in'], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
      XDG_CACHE_HOME: dir,
    },
  });
  return { ...run, port };
}

test('a start names every service by the port that Docker tells', async () => {
  const { status, stdout, port } = await started();
  expect(status).toBe(0);
  expect(stdout).toContain(
    `DB_TEST_ADMIN_URL=postgres://postgres:local-test-only@127.0.0.1:${String(port)}/postgres\n`,
  );
});

for (const service of ['postgres', 'redis', 'objects', 'rabbitmq']) {
  test(`a start that loses the port of ${service} fails, says so and names no service`, async () => {
    const { status, stdout, stderr } = await started({ forgets: service });
    expect(status).not.toBe(0);
    expect(stdout).toBe('');
    expect(stderr).toMatch(
      new RegExp(`test-services: .*port of \\S+-${service}$`, 'm'),
    );
  });
}
