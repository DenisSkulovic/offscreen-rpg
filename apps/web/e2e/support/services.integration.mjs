// What an end-to-end run starts for itself is gone when it ends, however it ends (engineering
// environment: the end-to-end tests need no preparation). Needs Docker.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL, URL } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const url = (file) => pathToFileURL(join(here, file)).href;
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));
/** Not the set of a real run, which may be open in this checkout. */
const SET = 'e2e-self-test';

/** A run that has its services and one application process, and says so with that process's id. */
function startRun(dir) {
  const script = `
    import { startServices } from '${url('services.ts')}';
    import { ManagedProcess } from '${url('processes.ts')}';
    const { env, containers } = await startServices('${repoRoot}', '${SET}');
    const app = new ManagedProcess({
      name: 'app',
      command: process.execPath,
      args: ['-e', 'setInterval(() => undefined, 1000)'],
      cwd: '${dir}',
      env: {},
      ready: () => Promise.resolve(true),
    }, '${dir}');
    await app.start();
    console.log(JSON.stringify({ containers, app: app.pid, database: env.DB_TEST_ADMIN_URL }));
    setInterval(() => undefined, 1000);
  `;
  return spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

const isAlive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
const runningContainers = () =>
  execFileSync('docker', ['ps', '-a', '--format', '{{.Names}}'], {
    encoding: 'utf8',
  }).split('\n');

for (const signal of ['SIGINT', 'SIGHUP']) {
  test(`a run ended by ${signal} leaves no service and no application process, and a second one beside it is refused`, async () => {
    const dir = mkdtempSync(join(tmpdir(), 'e2e-services-'));
    const run = startRun(dir);
    try {
      let errors = '';
      run.stderr.on('data', (chunk) => (errors += chunk));
      const started = await Promise.race([
        once(run.stdout, 'data').then(([line]) => JSON.parse(String(line))),
        once(run, 'exit').then(() => assert.fail(errors)),
      ]);
      assert.match(started.database, /^postgres:\/\/.*@127\.0\.0\.1:/);
      assert.equal(started.containers.length, 3);
      for (const name of started.containers) {
        assert.ok(runningContainers().includes(name), name);
      }

      const second = startRun(dir);
      let refusal = '';
      second.stderr.on('data', (chunk) => (refusal += chunk));
      assert.notEqual((await once(second, 'exit'))[0], 0);
      assert.match(refusal, /Another end-to-end run is open/);
      assert.ok(runningContainers().includes(started.containers[0]));

      run.kill(signal);
      await once(run, 'exit');
      assert.equal(isAlive(started.app), false);
      for (const name of started.containers) {
        assert.ok(!runningContainers().includes(name), name);
      }
    } finally {
      if (run.exitCode === null && run.signalCode === null) {
        run.kill('SIGTERM');
        await once(run, 'exit');
      }
      rmSync(dir, { recursive: true, force: true });
    }
  });
}

test('a run whose services do not start says to look at Docker, and may be tried again in the same window', () => {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-no-docker-'));
  try {
    writeFileSync(join(dir, 'docker'), '#!/bin/sh\nexit 1\n');
    chmodSync(join(dir, 'docker'), 0o755);
    const script = `
      import { startServices } from '${url('services.ts')}';
      for (const attempt of [1, 2]) {
        await startServices('${repoRoot}', '${SET}').catch((error) => console.log(error.message));
      }
    `;
    const output = execFileSync(
      process.execPath,
      ['--input-type=module', '-e', script],
      {
        encoding: 'utf8',
        env: { ...process.env, PATH: `${dir}:${process.env.PATH}` },
      },
    );
    assert.equal(output.match(/Is Docker running\?/g)?.length, 2, output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
