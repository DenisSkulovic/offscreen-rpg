// What a process of the stack that did not start says about itself: the only evidence left of a run
// whose machine is gone.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, onTestFinished, test, vi } from 'vitest';
import { ManagedProcess, type ProcessSpec } from './processes';

/** Prints 60 numbered lines, the last ten of them to stderr. */
const PRINTS = `for (let n = 1; n <= 60; n += 1) (n > 50 ? console.error : console.log)('line ' + n);`;

function managed(spec: Partial<ProcessSpec> & { readonly script?: string }) {
  const dir = mkdtempSync(join(tmpdir(), 'e2e-processes-'));
  const app = new ManagedProcess(
    {
      name: 'app',
      command: process.execPath,
      args: ['-e', spec.script ?? ''],
      cwd: dir,
      env: {},
      ready: () => Promise.resolve(false),
      ...spec,
    },
    dir,
  );
  onTestFinished(async () => {
    await app.stop(0);
    rmSync(dir, { recursive: true, force: true });
  });
  return { app, log: join(dir, 'app.log') };
}

function failureOf(app: ManagedProcess): Promise<string> {
  return app.start().then(() => 'it started', String);
}

test('a process that ends says its exit code and the last 40 lines of its log', async () => {
  const { app, log } = managed({ script: `${PRINTS} process.exitCode = 3;` });

  const message = await failureOf(app);

  expect(message).toContain('app did not become ready: it ended with code 3');
  expect(message).toContain(log);
  const lines = message.split('\n');
  expect(lines).toContain('line 21');
  expect(lines).toContain('line 60');
  expect(lines).not.toContain('line 20');
});

test('a very long line of the log is cut at its front, and what follows it stays', async () => {
  const { app } = managed({
    script: `console.log('x'.repeat(50_000)); console.log('the reason'); process.exitCode = 1;`,
  });

  const message = await failureOf(app);

  expect(message.split('\n')).toContain('the reason');
  expect(message.length).toBeLessThan(10_000);
});

test('a process ended by a signal says which', async () => {
  const { app } = managed({
    script: `process.kill(process.pid, 'SIGKILL');`,
  });

  const message = await failureOf(app);

  expect(message).toContain('it was ended by SIGKILL');
  expect(message).toContain('It printed nothing.');
});

test('a command that cannot be spawned says why', async () => {
  const { app } = managed({ command: '/nonexistent/command', args: [] });

  expect(await failureOf(app)).toMatch(/it could not be spawned: .*ENOENT/);
});

test('a process that does not answer within the limit says so, with its log', async () => {
  const now = Date.now.bind(Date);
  let passed = 0;
  vi.spyOn(Date, 'now').mockImplementation(() => now() + passed);
  const { app, log } = managed({
    script: `console.log('still busy'); setInterval(() => undefined, 1000);`,
    // Once it has printed, the whole limit of 90 s is over, without waiting for it.
    ready: () => {
      if (readFileSync(log, 'utf8').includes('still busy')) {
        passed = 90_000;
      }
      return Promise.resolve(false);
    },
  });

  const message = await failureOf(app);

  expect(message).toContain('it gave no answer within 90 s');
  expect(message.split('\n')).toContain('still busy');
});
