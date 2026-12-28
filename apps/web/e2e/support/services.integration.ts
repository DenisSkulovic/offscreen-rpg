// What an end-to-end run starts for itself is gone when it ends, however it ends (engineering
// environment: the end-to-end tests need no preparation). Needs Docker.
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { expect, onTestFailed, onTestFinished, test } from 'vitest';
import { z } from 'zod';

const url = (file: string) =>
  pathToFileURL(join(import.meta.dirname, file)).href;
const repoRoot = join(import.meta.dirname, '../../../../');
/** Not the set of a real run, which may be open in this checkout. */
const SET = 'e2e-self-test';

const startedSchema = z.object({
  containers: z.array(z.string()).length(3),
  app: z.number(),
  database: z.string(),
});

function temporaryFolder(): string {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-services-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  return dir;
}

/** A run that has its services and one application process, and says so with that process's id. */
function startRun(dir: string) {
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
  const run = spawn(process.execPath, ['--input-type=module', '-e', script], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let printed = '';
  let errors = '';
  run.stdout.on('data', (chunk) => (printed += String(chunk)));
  run.stderr.on('data', (chunk) => (errors += String(chunk)));
  // However a case fails: the application prints nothing unless it dies, which the run then says.
  onTestFailed(() => {
    console.log(`the run printed:\n${printed}${errors}`);
  });
  const exited = once(run, 'exit');
  onTestFinished(async () => {
    run.kill('SIGTERM');
    await exited;
  });
  return {
    /** Fails with what the run printed when it ends instead. */
    started: async () => {
      const line = await Promise.race([
        once(run.stdout, 'data').then(String),
        exited.then(() => assert.fail(errors)),
      ]);
      return startedSchema.parse(JSON.parse(line));
    },
    refusal: async () => {
      await exited;
      assert.notEqual(run.exitCode, 0);
      return errors;
    },
    end: async (signal: NodeJS.Signals) => {
      run.kill(signal);
      await exited;
    },
  };
}

const isAlive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Those of `names` that exist, running or not. */
const existing = (names: readonly string[]) => {
  const all = execFileSync('docker', ['ps', '-a', '--format', '{{.Names}}'], {
    encoding: 'utf8',
  }).split('\n');
  return names.filter((name) => all.includes(name));
};

// Each starts three containers, waits until they are ready and removes them again.
for (const signal of ['SIGINT', 'SIGHUP'] as const) {
  test(
    `a run ended by ${signal} leaves no service and no application process, and a second one beside it is refused`,
    { timeout: 60_000 },
    async () => {
      const dir = temporaryFolder();
      const run = startRun(dir);
      const { containers, app, database } = await run.started();
      expect(database).toMatch(/^postgres:\/\/.*@127\.0\.0\.1:/);
      expect(existing(containers)).toEqual(containers);

      const refusal = await startRun(dir).refusal();
      expect(refusal).toMatch(/Another end-to-end run is open/);
      expect(existing(containers)).toEqual(containers);

      await run.end(signal);
      // The run ends right after it kills the application, which the system may still list for a moment.
      await expect.poll(() => isAlive(app)).toBe(false);
      expect(existing(containers)).toEqual([]);
    },
  );
}

test('a run whose services do not start says to look at Docker, and may be tried again in the same window', () => {
  const dir = temporaryFolder();
  writeFileSync(join(dir, 'docker'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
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
      env: { ...process.env, PATH: `${dir}:${process.env.PATH ?? ''}` },
    },
  );
  expect(output.match(/Is Docker running\?/g)).toHaveLength(2);
});
