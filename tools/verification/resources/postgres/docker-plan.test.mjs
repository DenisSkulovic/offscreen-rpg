import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import test from 'node:test';

import {
  DOCKER_DESKTOP_READ_TIMEOUT_MS,
  VERIFY_RUN_LABEL,
  assertOwnedContainerIdentity,
  parseDockerDesktopWslIdentity,
  planPostgresDockerResource,
  readDockerDesktopWslFreeBytes,
  refuseDockerEnvOverrides,
} from './docker-plan.mjs';

const PINNED_IMAGE = 'docker.io/library/postgres:17.11-bookworm';
const IMAGE_ID =
  '665dc7b37ac52a17e298511414c21d23ffa4e6a6ef6225b3e5d59c7afb35e994';
const RUN_ID = 'abc123run';

/** @returns {import('./docker-plan.mjs').CommandResult} */
function ok(stdout = '') {
  return { ok: true, stdout, stderr: '' };
}

function buildHappyRun() {
  return (command, args) => {
    const key = `${command} ${args.join(' ')}`;
    if (key === 'docker context show') return ok('default\n');
    if (key.startsWith('docker context inspect')) {
      return ok('"unix:///var/run/docker.sock"\n');
    }
    if (key === 'docker info --format {{.DockerRootDir}}') {
      return ok('/var/lib/docker\n');
    }
    if (key.startsWith('docker image inspect')) {
      return ok(JSON.stringify(`sha256:${IMAGE_ID}`));
    }
    if (key.startsWith('docker pull')) {
      return {
        ok: false,
        stdout: '',
        stderr: 'unexpected pull in plan-only test',
      };
    }
    return { ok: false, stdout: '', stderr: `unexpected ${key}` };
  };
}

test('planPostgresDockerResource plans single profile with pinned local image', () => {
  const planned = planPostgresDockerResource({
    profile: 'single',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    run: buildHappyRun(),
    readMeminfo: () =>
      `MemAvailable: ${Math.ceil((768 * 1024 ** 2 + 2 * 1024 ** 3) / 1024)} kB\n`,
    readDiskFree: () => 8 * 1024 ** 3,
    random: (() => {
      let n = 0;
      return () => Buffer.alloc(32, n++);
    })(),
  });
  assert.equal(planned.ok, true);
  assert.equal(planned.plan.profile, 'single');
  assert.equal(planned.plan.image, PINNED_IMAGE);
  assert.equal(planned.plan.imageId, IMAGE_ID);
  assert.equal(planned.plan.labels[VERIFY_RUN_LABEL], RUN_ID);
  assert.equal(planned.plan.database, 'offscreen_db_test');
  assert.equal(planned.plan.credentials.adminPassword.length, 64);
  assert.notEqual(
    planned.plan.credentials.adminPassword,
    planned.plan.credentials.runtimePassword,
  );
  assert.equal(planned.plan.limits.memoryMiB, 768);
  assert.equal(planned.plan.limits.maxConnections, 100);
});

test('planPostgresDockerResource refuses non-local docker context', () => {
  const planned = planPostgresDockerResource({
    profile: 'single',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    run: (command, args) => {
      if (command === 'docker' && args[0] === 'context' && args[1] === 'show') {
        return ok('default\n');
      }
      if (command === 'docker' && args[0] === 'context') {
        return ok('"tcp://127.0.0.1:2375"\n');
      }
      if (command === 'docker' && args[0] === 'info') {
        return ok('/var/lib/docker\n');
      }
      return { ok: false, stdout: '', stderr: 'stop' };
    },
    readMeminfo: () => `MemAvailable: ${10 * 1024 * 1024} kB\n`,
    readDiskFree: () => 8 * 1024 ** 3,
  });
  assert.equal(planned.ok, false);
  assert.equal(planned.reason, 'docker-endpoint-not-local');
});

test('planPostgresDockerResource refuses low host memory', () => {
  const planned = planPostgresDockerResource({
    profile: 'constrained',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    run: buildHappyRun(),
    readMeminfo: () => 'MemAvailable: 1048576 kB\n',
    readDiskFree: () => 8 * 1024 ** 3,
  });
  assert.equal(planned.ok, false);
  assert.equal(planned.reason, 'insufficient-memory');
});

test('planPostgresDockerResource refuses unsupported profile', () => {
  const planned = planPostgresDockerResource({
    profile: 'replicated',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    run: buildHappyRun(),
    readMeminfo: () => `MemAvailable: ${20 * 1024 * 1024} kB\n`,
    readDiskFree: () => 8 * 1024 ** 3,
  });
  assert.equal(planned.ok, false);
  assert.equal(planned.reason, 'unsupported-profile');
});

test('assertOwnedContainerIdentity refuses foreign run label and image id', () => {
  const plan = {
    runId: RUN_ID,
    imageId: IMAGE_ID,
    labels: { [VERIFY_RUN_LABEL]: RUN_ID },
  };
  const foreignLabel = assertOwnedContainerIdentity({
    containerId: 'abcabcabcabc',
    plan,
    run: () =>
      ok(
        JSON.stringify([
          {
            Image: `sha256:${IMAGE_ID}`,
            Config: { Labels: { [VERIFY_RUN_LABEL]: 'other-run' } },
          },
        ]),
      ),
  });
  assert.equal(foreignLabel.ok, false);
  assert.equal(foreignLabel.reason, 'foreign-run-label');

  const foreignImage = assertOwnedContainerIdentity({
    containerId: 'abcabcabcabc',
    plan,
    run: () =>
      ok(
        JSON.stringify([
          {
            Image:
              'sha256:deadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef',
            Config: { Labels: { [VERIFY_RUN_LABEL]: RUN_ID } },
          },
        ]),
      ),
  });
  assert.equal(foreignImage.ok, false);
  assert.equal(foreignImage.reason, 'foreign-image-id');
});

test('refuseDockerEnvOverrides rejects docker and database url overrides', () => {
  assert.equal(
    refuseDockerEnvOverrides({ DOCKER_HOST: 'tcp://evil' }).ok,
    false,
  );
  assert.equal(
    refuseDockerEnvOverrides({ DATABASE_URL: 'postgres://x' }).ok,
    false,
  );
  assert.equal(refuseDockerEnvOverrides({}).ok, true);
});

// ---- VER02-R01: Docker Desktop WSL engine-side capacity admission
const ENGINE_ID = '8ff2a0be-c4e2-4dfb-abfe-43a8fe178269';
const DESKTOP_IDENTITY = `${ENGINE_ID}|Docker Desktop|6.18.58.1-microsoft-standard-WSL2\n`;
const MEM_OK = () =>
  `MemAvailable: ${Math.ceil((768 * 1024 ** 2 + 2 * 1024 ** 3) / 1024)} kB\n`;
const GIB = 1024 ** 3;

/**
 * Functional fake of the docker CLI and wsl.exe. `wsl` overrides: running (stdout of --list), measure (stdout), or a full
 * result object / thrower for either command.
 */
function desktopRun({ identity = DESKTOP_IDENTITY, wsl = {} } = {}) {
  const calls = [];
  const happy = buildHappyRun();
  const run = (command, args, opts) => {
    calls.push({ command, args, opts });
    if (command === 'wsl.exe') {
      const isList = args[0] === '--list';
      const spec = isList ? wsl.list : wsl.measure;
      if (typeof spec === 'function') return spec();
      if (spec && typeof spec === 'object') return spec;
      if (isList)
        return ok(wsl.running ?? 'Ubuntu-24.04\r\ndocker-desktop\r\n');
      return ok(
        wsl.measure ??
          `pid=134\nengine-id=${ENGINE_ID}\nbsize=4096\nbavail=${(232730792).toString()}\n`,
      );
    }
    if (
      command === 'docker' &&
      args.join(' ') ===
        'info --format {{.ID}}|{{.OperatingSystem}}|{{.KernelVersion}}'
    ) {
      return identity === null
        ? { ok: false, stdout: '', stderr: 'x' }
        : ok(identity);
    }
    return happy(command, args);
  };
  return {
    run,
    calls,
    wslCalls: () => calls.filter((c) => c.command === 'wsl.exe'),
  };
}

function planDesktop(options = {}, extra = {}) {
  const fake = desktopRun(options);
  const forbidden = [];
  const planned = planPostgresDockerResource({
    profile: 'single',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    run: fake.run,
    readMeminfo: MEM_OK,
    // Neither Ubuntu nor Windows free space may ever stand in for the engine's capacity.
    readDiskFree: (path) => {
      forbidden.push(path);
      return 900 * GIB;
    },
    ...extra,
  });
  return { planned, fake, forbidden };
}

test('Docker Desktop WSL: valid engine-side capacity plans, measured through the daemon root, never via host statfs', () => {
  const { planned, fake, forbidden } = planDesktop();
  assert.equal(planned.ok, true);
  assert.equal(planned.plan.preflight.diskMeasure, 'docker-desktop-wsl');
  assert.equal(planned.plan.preflight.diskFreeBytes, 4096 * 232730792);
  assert.equal(planned.plan.preflight.dockerRoot, '/var/lib/docker');
  assert.deepEqual(
    forbidden,
    [],
    'host readDiskFree is never consulted for a positively identified Docker Desktop engine',
  );
  const [list, measure] = fake.wslCalls();
  assert.deepEqual(
    list.args,
    ['--list', '--running', '--quiet'],
    'does not start a stopped distribution',
  );
  assert.equal(list.opts.timeoutMs, DOCKER_DESKTOP_READ_TIMEOUT_MS);
  assert.deepEqual(measure.args.slice(0, 6), [
    '--distribution',
    'docker-desktop',
    '--cd',
    '/',
    '--exec',
    '/bin/sh',
  ]);
  assert.equal(measure.args[6], '-c');
  assert.equal(
    measure.args.at(-1),
    '/var/lib/docker',
    'root passed positionally, never interpolated into the script',
  );
  assert.ok(!measure.args[7].includes('/var/lib/docker'));
  assert.ok(
    /comm/.test(measure.args[7]) &&
      /engine-id/.test(measure.args[7]) &&
      /stat -f/.test(measure.args[7]),
  );
  assert.ok(
    !/\b(rm|mount|nsenter|sudo|chmod|chown|mv|kill)\b/.test(measure.args[7]),
    'read-only script',
  );
  assert.equal(measure.opts.timeoutMs, DOCKER_DESKTOP_READ_TIMEOUT_MS);
});

test('Docker Desktop WSL: capacity is measured afresh by every plan', () => {
  let bavail = 1_000_000;
  const measure = () =>
    ok(`pid=134\nengine-id=${ENGINE_ID}\nbsize=4096\nbavail=${bavail}\n`);
  const first = planDesktop({ wsl: { measure } }).planned;
  bavail = 2_000_000;
  const second = planDesktop({ wsl: { measure } }).planned;
  assert.equal(first.plan.preflight.diskFreeBytes, 4096 * 1_000_000);
  assert.equal(second.plan.preflight.diskFreeBytes, 4096 * 2_000_000);
});

test('Docker Desktop WSL: insufficient engine capacity refuses at the unchanged 2 GiB threshold', () => {
  const at = (bytes) =>
    planDesktop({
      wsl: {
        measure: `pid=1\nengine-id=${ENGINE_ID}\nbsize=4096\nbavail=${bytes / 4096}\n`,
      },
    }).planned;
  const low = at(2 * GIB - 4096);
  assert.equal(low.ok, false);
  assert.equal(low.reason, 'insufficient-disk');
  assert.equal(low.diskFreeBytes, 2 * GIB - 4096);
  assert.equal(low.diskMeasure, 'docker-desktop-wsl');
  assert.equal(low.requiredBytes, 2 * GIB);
  assert.equal(
    at(2 * GIB).ok,
    true,
    'exactly the threshold is admitted, as on the native route',
  );
});

test('Docker Desktop WSL: wrong engine identity refuses (daemon engine-id differs from the CLI engine)', () => {
  const other = '00000000-0000-4000-8000-000000000000';
  const { planned } = planDesktop({
    wsl: {
      measure: `pid=134\nengine-id=${other}\nbsize=4096\nbavail=999999999\n`,
    },
  });
  assert.equal(planned.ok, false);
  assert.equal(planned.reason, 'docker-desktop-capacity-unverified');
  assert.equal(planned.detail, 'engine-identity-mismatch');
});

test('Docker Desktop WSL: unavailable reader refuses without substituting host capacity', () => {
  for (const [label, wsl, detail] of [
    [
      'wsl.exe missing',
      { list: { ok: false, stdout: '', stderr: '', missing: true } },
      'reader-unavailable',
    ],
    [
      'wsl.exe throws',
      {
        list: () => {
          throw new Error('spawn');
        },
      },
      'reader-unavailable',
    ],
    [
      'distro not running',
      { running: 'Ubuntu-24.04\r\n' },
      'distro-not-running',
    ],
    [
      'no running distributions',
      { running: 'There are no running distributions.\r\n' },
      'distro-not-running',
    ],
  ]) {
    const { planned, forbidden } = planDesktop({ wsl });
    assert.equal(planned.ok, false, label);
    assert.equal(planned.reason, 'docker-desktop-capacity-unverified', label);
    assert.equal(planned.detail, detail, label);
    assert.deepEqual(forbidden, [], label);
  }
  const failedMeasure = planDesktop({
    wsl: { measure: { ok: false, stdout: '', stderr: '' } },
  }).planned;
  assert.equal(failedMeasure.detail, 'reader-failed');
  const throwing = planDesktop({
    wsl: {
      measure: () => {
        throw new Error('spawn');
      },
    },
  }).planned;
  assert.equal(throwing.detail, 'reader-unavailable');
});

test('Docker Desktop WSL: UTF-16 style list output (NUL padded, BOM) is decoded for the running check', () => {
  const utf16 = '\uFEFF' + [...'docker-desktop\r\n'].join('\0');
  assert.equal(planDesktop({ wsl: { running: utf16 } }).planned.ok, true);
  assert.equal(
    planDesktop({
      wsl: {
        running: '\uFFFD\uFFFDd\0o\0c\0k\0e\0r\0-\0d\0e\0s\0k\0t\0o\0p\0\r\n',
      },
    }).planned.ok,
    true,
  );
  assert.equal(
    planDesktop({ wsl: { running: 'docker-desktop-other\r\n' } }).planned
      .detail,
    'distro-not-running',
    'exact name match only',
  );
});

test('Docker Desktop WSL: malformed reader output refuses', () => {
  const body = (o = {}) => {
    const v = {
      pid: '134',
      id: ENGINE_ID,
      bsize: '4096',
      bavail: '232730792',
      ...o,
    };
    return `pid=${v.pid}\nengine-id=${v.id}\nbsize=${v.bsize}\nbavail=${v.bavail}\n`;
  };
  for (const [label, measure] of [
    ['empty', ''],
    ['non-numeric bavail', body({ bavail: '12x' })],
    ['negative bavail', body({ bavail: '-5' })],
    ['decimal bavail', body({ bavail: '1.5' })],
    ['hex bavail', body({ bavail: '0xff' })],
    ['zero block size', body({ bsize: '0' })],
    [
      'overflowing product',
      body({ bsize: '999999999', bavail: '999999999999999999' }),
    ],
    ['extra line', body() + 'extra=1\n'],
    ['missing line', body().split('\n').slice(0, 3).join('\n') + '\n'],
    [
      'reordered lines',
      body().split('\n').filter(Boolean).reverse().join('\n') + '\n',
    ],
    ['uppercase engine id', body({ id: ENGINE_ID.toUpperCase() })],
    ['prose', 'No such file or directory\n'],
  ]) {
    const { planned, forbidden } = planDesktop({ wsl: { measure } });
    assert.equal(planned.ok, false, label);
    assert.equal(planned.reason, 'docker-desktop-capacity-unverified', label);
    assert.ok(
      ['reader-malformed', 'engine-identity-mismatch'].includes(planned.detail),
      `${label}: ${planned.detail}`,
    );
    assert.deepEqual(forbidden, [], label);
  }
});

test('Docker Desktop WSL: a timed-out reader command refuses (listing or measuring)', () => {
  const timeout = {
    ok: false,
    status: null,
    stdout: '',
    stderr: '',
    timedOut: true,
  };
  for (const wsl of [{ list: timeout }, { measure: timeout }]) {
    const { planned, forbidden } = planDesktop({ wsl });
    assert.equal(planned.ok, false);
    assert.equal(planned.reason, 'docker-desktop-capacity-unverified');
    assert.equal(planned.detail, 'reader-timeout');
    assert.deepEqual(forbidden, []);
  }
});

test('Docker Desktop WSL: an unsafe DockerRootDir is never handed to the reader', () => {
  for (const root of [
    '/var/lib/../etc',
    '/var/lib/docker; id',
    '/var/lib/do cker',
    '/a/$(id)',
    '/a/`id`',
    '/',
  ]) {
    const fake = desktopRun();
    const run = (command, args, opts) =>
      command === 'docker' &&
      args.join(' ') === 'info --format {{.DockerRootDir}}'
        ? ok(`${root}\n`)
        : fake.run(command, args, opts);
    const planned = planPostgresDockerResource({
      profile: 'single',
      runId: RUN_ID,
      live: false,
      env: {},
      platform: 'linux',
      run,
      readMeminfo: MEM_OK,
      readDiskFree: () => 900 * GIB,
    });
    assert.equal(planned.ok, false, root);
    assert.equal(planned.reason, 'docker-desktop-capacity-unverified', root);
    assert.equal(planned.detail, 'docker-root-unsafe', root);
    assert.deepEqual(fake.wslCalls(), [], root);
  }
});

test('ordinary Linux compatibility: non-Desktop engines keep the injected native statfs route and never call wsl.exe', () => {
  for (const identity of [
    'ABCD:EFGH:IJKL:MNOP:QRST:UVWX:YZ12:3456|Ubuntu 24.04.1 LTS|6.8.0-45-generic\n',
    `${ENGINE_ID}|Docker Desktop|6.8.0-generic\n`,
    `${ENGINE_ID}|Ubuntu|6.18.58.1-microsoft-standard-WSL2\n`,
    `${ENGINE_ID}|Docker Desktop|6.18.58.1-microsoft-standard-WSL2\nextra\n`,
    'not-an-identity\n',
    '',
    null,
  ]) {
    const { planned, fake, forbidden } = planDesktop({ identity });
    assert.equal(planned.ok, true, String(identity));
    assert.equal(planned.plan.preflight.diskMeasure, 'native-statfs');
    assert.equal(planned.plan.preflight.diskFreeBytes, 900 * GIB);
    assert.deepEqual(forbidden, ['/var/lib/docker']);
    assert.deepEqual(fake.wslCalls(), []);
  }
  // native route keeps its refusals
  const low = planDesktop(
    { identity: null },
    { readDiskFree: () => GIB },
  ).planned;
  assert.equal(low.reason, 'insufficient-disk');
  assert.equal(low.diskMeasure, 'native-statfs');
  assert.equal(
    planDesktop({ identity: null }, { readDiskFree: () => null }).planned
      .reason,
    'insufficient-disk',
  );
});

test('Docker Desktop WSL: non-Linux planning does not probe the Desktop identity; memory, endpoint, image and read-only checks are unchanged', () => {
  const fake = desktopRun();
  const planned = planPostgresDockerResource({
    profile: 'single',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'win32',
    run: fake.run,
    readMeminfo: MEM_OK,
    readDiskFree: () => 8 * GIB,
  });
  assert.equal(planned.ok, true);
  assert.deepEqual(fake.wslCalls(), []);
  assert.equal(planned.plan.preflight.diskMeasure, 'native-statfs');
  // memory still gates before capacity, and the endpoint gate is untouched
  const lowMem = planDesktop(
    {},
    { readMeminfo: () => 'MemAvailable: 1024 kB\n' },
  ).planned;
  assert.equal(lowMem.reason, 'insufficient-memory');
  const npipe = planPostgresDockerResource({
    profile: 'single',
    runId: RUN_ID,
    live: false,
    env: {},
    platform: 'linux',
    readMeminfo: MEM_OK,
    run: (c, a) =>
      a.join(' ').startsWith('context inspect')
        ? ok('"npipe:////./pipe/dockerDesktopLinuxEngine"')
        : desktopRun().run(c, a),
  });
  assert.equal(npipe.reason, 'docker-endpoint-not-local');
  const { fake: f } = planDesktop();
  assert.ok(
    f.calls.every((c) => c.command === 'wsl.exe' || c.command === 'docker'),
  );
  assert.ok(
    !f.calls.some(
      (c) =>
        c.command === 'docker' &&
        ['pull', 'create', 'run', 'start', 'rm'].includes(c.args[0]),
    ),
    'planning stays read-only',
  );
});

test('parseDockerDesktopWslIdentity and the reader are strict and credential-free', () => {
  assert.deepEqual(parseDockerDesktopWslIdentity(DESKTOP_IDENTITY), {
    id: ENGINE_ID,
  });
  assert.equal(
    parseDockerDesktopWslIdentity(DESKTOP_IDENTITY.toUpperCase()),
    null,
  );
  assert.equal(parseDockerDesktopWslIdentity(undefined), null);
  const result = readDockerDesktopWslFreeBytes({
    run: desktopRun().run,
    engineId: ENGINE_ID,
    dockerRoot: '/var/lib/docker',
  });
  assert.deepEqual(Object.keys(result).sort(), ['bytes', 'ok']);
  const refusal = readDockerDesktopWslFreeBytes({
    run: desktopRun().run,
    engineId: 'not-an-id',
    dockerRoot: '/var/lib/docker',
  });
  assert.deepEqual(refusal, { ok: false, detail: 'engine-identity-mismatch' });
});
