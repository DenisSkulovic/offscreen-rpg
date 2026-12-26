// `with-test-services.sh` starts the test services for a command that has none (engineering
// environment: the integration tests of every unit need no preparation). The services script and
// Docker are stand-ins that write down their calls; the shell, its processes and signals are real.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { expect, onTestFinished, test, vi } from 'vitest';

const WRAPPER = join(import.meta.dirname, '../with-test-services.sh');

/** Like the Docker client, it takes some time and ends on a signal, even one its parent ignores. */
const SLOW_DOCKER = `
  for (const name of ['SIGINT', 'SIGHUP', 'SIGTERM']) process.on(name, () => process.exit(1));
  setTimeout(() => {
    require('node:fs').appendFileSync(process.argv[2], process.argv[1] + ' done\\n');
  }, 300);`;

/** A checkout of its own with the wrapper, whose Docker answers with `dockerStatus`. */
function checkout({ dockerStatus = 0, startStatus = 0, slow = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'with-test-services-'));
  onTestFinished(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const calls = join(dir, 'calls');
  const executable = (file: string, body: string) => {
    writeFileSync(join(dir, file), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  };
  mkdirSync(join(dir, 'scripts'));
  mkdirSync(join(dir, 'bin'));
  copyFileSync(WRAPPER, join(dir, 'scripts/with-test-services.sh'));
  executable('bin/docker', `exit ${String(dockerStatus)}`);
  executable(
    'scripts/test-services.sh',
    `echo "$*" >> '${calls}'
     ${slow ? `'${process.execPath}' -e "${SLOW_DOCKER}" "$1" '${calls}'` : ''}
     [ "$1" = start ] || exit 0
     echo 'export DB_TEST_ADMIN_URL=postgres://started'
     exit ${String(startStatus)}`,
  );

  const start = (
    command: string,
    { args = [], env = {} }: { args?: string[]; env?: NodeJS.ProcessEnv } = {},
  ) => {
    const { DB_TEST_ADMIN_URL: _inherited, ...inherited } = process.env;
    const run = spawn(
      join(dir, 'scripts/with-test-services.sh'),
      ['sh', '-c', command, 'command', ...args],
      {
        // A group of its own, as a terminal gives the command it runs.
        detached: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: {
          ...inherited,
          PATH: `${join(dir, 'bin')}${delimiter}${process.env.PATH ?? ''}`,
          ...env,
        },
      },
    );
    let output = '';
    run.stdout.on('data', (chunk) => (output += String(chunk)));
    run.stderr.on('data', (chunk) => (output += String(chunk)));
    const closed = once(run, 'close');
    const signal = (name: NodeJS.Signals) => {
      if (run.pid && run.exitCode === null && run.signalCode === null) {
        process.kill(-run.pid, name);
      }
    };
    onTestFinished(async () => {
      signal('SIGKILL');
      await closed;
    });
    return {
      output: () => output,
      signal,
      ended: async () => {
        await closed;
        return { status: run.exitCode, output };
      },
    };
  };
  return {
    start,
    calls: () =>
      existsSync(calls) ? readFileSync(calls, 'utf8').trim().split('\n') : [],
  };
}

const STARTED_AND_REMOVED = ['start integration', 'stop integration'];

test('a command without services gets them, and they are removed after it', async () => {
  const { start, calls } = checkout();
  const run = await start('echo "services: $DB_TEST_ADMIN_URL"').ended();
  expect(run).toEqual({ status: 0, output: 'services: postgres://started\n' });
  expect(calls()).toEqual(STARTED_AND_REMOVED);
});

test('a failed command removes its services and keeps its exit status', async () => {
  const { start, calls } = checkout();
  expect(await start('exit 7').ended()).toEqual({ status: 7, output: '' });
  expect(calls()).toEqual(STARTED_AND_REMOVED);
});

for (const signal of ['SIGINT', 'SIGHUP', 'SIGTERM'] as const) {
  test(`a command ended by ${signal} removes its services`, async () => {
    const { start, calls } = checkout();
    const run = start('echo running; exec sleep 60');
    await vi.waitFor(() => {
      expect(run.output()).toBe('running\n');
    });
    run.signal(signal);
    expect((await run.ended()).status).not.toBe(0);
    expect(calls()).toEqual(STARTED_AND_REMOVED);
  });
}

test('a second signal does not interrupt the removal', async () => {
  const { start, calls } = checkout({ slow: true });
  const run = start('echo running; exec sleep 60');
  await vi.waitFor(() => {
    expect(run.output()).toBe('running\n');
  });
  run.signal('SIGINT');
  await vi.waitFor(() => {
    expect(calls()).toContain('stop integration');
  });
  await setTimeout(100);
  run.signal('SIGINT');
  await run.ended();
  expect(calls().at(-1)).toBe('stop done');
});

test('a signal while the services start lets the start end, and then removes them', async () => {
  const { start, calls } = checkout({ slow: true });
  const run = start('echo ran');
  await vi.waitFor(() => {
    expect(calls()).toEqual(['start integration']);
  });
  await setTimeout(100);
  run.signal('SIGINT');
  expect(await run.ended()).toEqual({ status: 130, output: '' });
  expect(calls()).toEqual([
    'start integration',
    'start done',
    'stop integration',
    'stop done',
  ]);
});

test('a process that the command leaves behind does not refuse the next run', async () => {
  const { start } = checkout();
  await start('sleep 5 >/dev/null 2>&1 &').ended();
  expect((await start('echo ran').ended()).status).toBe(0);
});

test('services that are already named are used and left alone', async () => {
  const { start, calls } = checkout();
  const run = await start('echo "services: $DB_TEST_ADMIN_URL"', {
    env: { DB_TEST_ADMIN_URL: 'postgres://mine' },
  }).ended();
  expect(run).toEqual({ status: 0, output: 'services: postgres://mine\n' });
  expect(calls()).toEqual([]);
});

for (const args of [
  ['--filter=@offscreen/api'],
  ['--filter', '@offscreen/api'],
  ['-F', '@offscreen/api'],
]) {
  test(`a run for chosen units (${args.join(' ')}) starts no services`, async () => {
    const { start, calls } = checkout();
    const run = await start('echo "$@"', { args }).ended();
    expect(run).toEqual({ status: 0, output: `${args.join(' ')}\n` });
    expect(calls()).toEqual([]);
  });
}

test('without Docker the command does not run, and one message says why', async () => {
  const { start, calls } = checkout({ dockerStatus: 1 });
  const { status, output } = await start('echo ran').ended();
  expect(status).toBe(1);
  expect(output).toMatch(/^[^\n]*need Docker[^\n]*\n$/);
  expect(calls()).toEqual([]);
});

test('services that do not start are removed, and the command does not run', async () => {
  const { start, calls } = checkout({ startStatus: 3 });
  expect(await start('echo ran').ended()).toEqual({ status: 3, output: '' });
  expect(calls()).toEqual(STARTED_AND_REMOVED);
});

test('a second run in one checkout is refused and leaves the services of the first', async () => {
  const { start, calls } = checkout();
  const first = start('echo running; exec sleep 60');
  await vi.waitFor(() => {
    expect(first.output()).toBe('running\n');
  });
  const second = await start('echo ran').ended();
  expect(second.status).toBe(1);
  expect(second.output).toMatch(/^Another run .*\n$/);
  expect(calls()).toEqual(['start integration']);
});
