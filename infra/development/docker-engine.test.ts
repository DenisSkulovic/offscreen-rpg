import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { acceptEngine, main } from './docker-engine.ts';
import type { Engine } from './docker-engine.ts';
import { machine, refused } from './tests/docker-machine.fixture.ts';
import type { FakeMachine } from './tests/docker-machine.fixture.ts';

const PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';

const DESKTOP: Engine = {
  context: 'desktop-linux',
  host: PIPE,
  skipTlsVerify: 'false',
};

const PROBE = 'docker-desktop|linux|Docker Desktop\n';

test('engine: Docker Desktop on its own pipe is accepted', () => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => PROBE, machine()),
    { ok: true, via: 'desktop-pipe' },
  );
});

test.each<[string, Partial<Engine>, string]>([
  ['wrong context name on the exact pipe', { context: 'x' }, 'engine-context'],
  ['other pipe', { host: 'npipe:////./pipe/docker_engine' }, 'engine-host'],
  ['pipe case variant', { host: PIPE.toLowerCase() }, 'engine-host'],
  ['tcp', { host: 'tcp://127.0.0.1:2375' }, 'engine-host'],
  ['ssh', { host: 'ssh://u@h' }, 'engine-host'],
  ['fd', { host: 'fd://' }, 'engine-host'],
  ['bare unix scheme without path', { host: 'unix:///' }, 'engine-host'],
  ['SkipTLSVerify true', { skipTlsVerify: 'true' }, 'engine-tls'],
])(
  'engine negative, without asking the engine: %s (%o) -> %s',
  (_, change, code) => {
    const probe = vi.fn(() => PROBE);
    assert.deepEqual(
      acceptEngine({ ...DESKTOP, ...change }, probe, machine()),
      refused(code),
    );
    assert.equal(probe.mock.calls.length, 0);
  },
);

test.each([
  ['OperatingSystem differs', 'docker-desktop|linux|Ubuntu'],
  ['with trailing junk', 'docker-desktop|linux|Docker Desktop \n'],
])('engine negative: probe %s (%j) -> engine-probe', (_, probe) => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => probe, machine()),
    refused('engine-probe'),
  );
});

test.each([
  ['the command failed', ''],
  // An older client prints the empty fields and ends well where no engine answers.
  ['empty fields', '||\n'],
])(
  'DEV-62 a Desktop engine that does not answer is told apart from another engine: %s (%j)',
  (_, probe) => {
    assert.deepEqual(
      acceptEngine(DESKTOP, () => probe, machine()),
      refused('engine-silent'),
    );
  },
);

test.each<[string, string, (io: FakeMachine) => void]>([
  [
    'missing /mnt/wsl/docker-desktop',
    'engine-absent',
    (m) => {
      m.desktopMarker = false;
    },
  ],
  [
    'distro underivable',
    'distro-underivable',
    (m) => {
      m.wslRoot = 'x';
    },
  ],
  [
    'wslpath fails',
    'wslpath-failed',
    (m) => {
      m.wslFails = true;
    },
  ],
])('engine negative: %s -> %s', (_, code, change) => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => PROBE, machine(change)),
    refused(code),
  );
});

test.each([
  [
    'accepted',
    ['engine', 'default', 'unix:///run/d.sock', 'false'],
    { code: 0, out: 'ok unix-socket\n', err: '' },
  ],
  [
    'refused',
    ['engine', 'x', 'tcp://h:1', 'false'],
    { code: 1, out: '', err: 'refuse engine-host\n' },
  ],
  [
    'too few arguments',
    ['engine', 'a'],
    {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify>\n',
    },
  ],
  [
    'another command',
    ['bogus', 'a', 'b', 'c'],
    {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify>\n',
    },
  ],
])('CLI: argv shapes, exit codes: %s', (_, argv, answer) => {
  assert.deepEqual(
    main(argv, () => PROBE, machine()),
    answer,
  );
});
