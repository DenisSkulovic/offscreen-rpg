import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  REDIS_COMPOSE,
  TEMPORAL_COMPOSE,
  configured,
  owned,
  ownedRedis,
  ownedTemporal,
  refused,
  run,
  temporalConfigured,
  tree,
} from './launcher.fixture.mjs';

// DEV-D01-08: Docker Desktop (WSL2) bind-source and engine identity through the launcher. Real io, no
// fake io: UNC forms are driven by the wslpath stub; opaque and pipe acceptance depend on the host
// filesystem (/mnt/wsl) and are proven only by docker-identity.test.mjs and the native gate.
const ROOT_OF = (distro) => `\\\\wsl.localhost\\${distro}\\`;

const unc = (path, distro) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;

const PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';

/** Rewrites every path-valued bind Source and Compose path label of a scenario to the UNC spelling. */
function withUnc(scenario, distro) {
  const c = scenario.container;
  for (const key of [
    'com.docker.compose.project.working_dir',
    'com.docker.compose.project.config_files',
  ])
    c.labels[key] = unc(c.labels[key], distro);
  for (const m of c.mounts)
    if (m.Type === 'bind') m.Source = unc(m.Source, distro);
  return { ...scenario, wslroot: ROOT_OF(distro) };
}

test('UNC and exact bind sources and labels are recognized for PostgreSQL, Redis and Temporal under a unix context', async () => {
  const pg = await run(['stop'], withUnc(owned(), 'Real'));
  assert.equal(pg.status, 0, pg.stderr);
  assert.match(pg.log, / stop postgres\n$/);
  // Mixed: exact bind Source with UNC path labels is also the same identity.
  const mixed = withUnc(owned(), 'Real');
  mixed.container.mounts[1].Source = `${tree}/infra/development/postgres-init.sh`;
  const mixedRun = await run(['stop'], mixed);
  assert.equal(mixedRun.status, 0, mixedRun.stderr);
  await configured();
  const redis = await run(
    ['service', 'redis', 'ps'],
    withUnc(ownedRedis(), 'Real'),
  );
  assert.equal(redis.status, 0, redis.stderr);
  assert.match(redis.log, REDIS_COMPOSE('ps redis'));
  await temporalConfigured();
  const temporal = await run(
    ['service', 'temporal', 'ps'],
    withUnc(ownedTemporal(), 'Real'),
  );
  assert.equal(temporal.status, 0, temporal.stderr);
  assert.match(temporal.log, TEMPORAL_COMPOSE('ps temporal'));
  for (const { log } of [pg, mixedRun, redis, temporal])
    assert.doesNotMatch(log, / rm | down |prune/);
});

test('the distro comes from wslpath -w /, never from WSL_DISTRO_NAME', async () => {
  const decoyEnv = { WSL_DISTRO_NAME: 'Decoy' };
  const real = await run(['stop'], withUnc(owned(), 'Real'), decoyEnv);
  assert.equal(real.status, 0, real.stderr);
  for (const [name, scenario] of Object.entries({
    'UNC source of the env distro while wslpath answers Real': {
      ...withUnc(owned(), 'Decoy'),
      wslroot: ROOT_OF('Real'),
    },
  }))
    await refused(['stop'], scenario, decoyEnv, name);
  // Without any wslpath answer a UNC source is underivable and refused, even with a matching env distro.
  await refused(
    ['stop'],
    { ...withUnc(owned(), 'Real'), wslroot: null },
    { WSL_DISTRO_NAME: 'Real' },
    'underivable distro',
  );
  // Redis and Temporal use the same derivation.
  await configured();
  await refused(
    ['service', 'redis', 'ps'],
    { ...withUnc(ownedRedis(), 'Decoy'), wslroot: ROOT_OF('Real') },
    decoyEnv,
    'redis decoy',
  );
  await temporalConfigured();
  await refused(
    ['service', 'temporal', 'ps'],
    { ...withUnc(ownedTemporal(), 'Decoy'), wslroot: ROOT_OF('Real') },
    decoyEnv,
    'temporal decoy',
  );
});

test('an opaque bind source is refused in the real-io tree (no mirror entry), even with exact labels', async () => {
  const { createHash } = await import('node:crypto');
  const init = `${tree}/infra/development/postgres-init.sh`;
  const hash = createHash('sha256').update(init, 'utf8').digest('hex');
  const opaque = (h) =>
    `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/Real/${h}`;
  for (const [name, source] of Object.entries({
    'correct hash, absent entry': opaque(hash),
    'foreign hash': opaque('f'.repeat(64)),
    'malformed hash': opaque('z'.repeat(64)),
    'other distro': opaque(hash).replace('/Real/', '/Decoy/'),
  })) {
    // Labels stay exact: they must not rescue the bad source (label-only negative).
    const scenario = owned({ wslroot: ROOT_OF('Real') });
    scenario.container.mounts[1].Source = source;
    for (const action of ['stop', 'db'])
      await refused([action], scenario, {}, `${action}: ${name}`);
  }
  // Opaque spelling is never accepted as a Compose path label.
  const label = owned({ wslroot: ROOT_OF('Real') });
  label.container.labels['com.docker.compose.project.working_dir'] = opaque(
    createHash('sha256').update(tree, 'utf8').digest('hex'),
  );
  await refused(['stop'], label, {}, 'opaque label');
});

test('UNC refusals: other distro, other path, case variants and wrong labels never mutate', async () => {
  const init = `${tree}/infra/development/postgres-init.sh`;
  const workingDirLabel = 'com.docker.compose.project.working_dir';
  const configFilesLabel = 'com.docker.compose.project.config_files';
  const cases = {
    'source of another path': (c) => {
      c.mounts[1].Source = unc(`${tree}/infra/development/other.sh`, 'Real');
    },
    'source with another case': (c) => {
      c.mounts[1].Source = unc(init, 'Real').toUpperCase();
    },
    'source with trailing separator': (c) => {
      c.mounts[1].Source = `${unc(init, 'Real')}\\`;
    },
    'source of another distro': (c) => {
      c.mounts[1].Source = unc(init, 'Other');
    },
    'label of another distro': (c) => {
      c.labels[workingDirLabel] = unc(tree, 'Other');
    },
    'label of another path': (c) => {
      c.labels[configFilesLabel] = unc('/elsewhere/compose.yaml', 'Real');
    },
  };
  for (const [name, change] of Object.entries(cases)) {
    const scenario = withUnc(owned(), 'Real');
    change(scenario.container);
    await refused(['stop'], scenario, {}, name);
  }
});

/** Runs with DOCKER_CONTEXT=desktop-linux (rewritten in the ignored env file and restored). */
async function onDesktopContext(fn) {
  const file = join(tree, '.env.compose');
  const original = readFileSync(file, 'utf8');
  writeFileSync(
    file,
    original.replace('DOCKER_CONTEXT=ctx', 'DOCKER_CONTEXT=desktop-linux'),
  );
  try {
    return await fn();
  } finally {
    writeFileSync(file, original);
  }
}

test('non-unix engines other than the exact Desktop pipe are refused without mutation', async () => {
  const wsl = { wslroot: ROOT_OF('Real') };
  for (const [name, patch] of Object.entries({
    'other pipe': { ctxhost: 'npipe:////./pipe/other' },
    'pipe of a differently named context': { ctxhost: PIPE },
    'tcp endpoint': { ctxhost: 'tcp://127.0.0.1:2375' },
    'ssh endpoint': { ctxhost: 'ssh://host' },
    'fd endpoint': { ctxhost: 'fd://' },
    'tls verification skipped': {
      ctxhost: 'tcp://127.0.0.1:2376',
      ctxskip: 'true',
    },
  })) {
    const r = await refused(['db'], owned({ ...wsl, ...patch }), {}, name);
    assert.match(r.stderr, /Docker context must use a local unix socket/, name);
  }
  await onDesktopContext(async () => {
    for (const [name, patch] of Object.entries({
      'other pipe': {
        ctxhost: 'npipe:////./pipe/other',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'tcp endpoint': {
        ctxhost: 'tcp://127.0.0.1:2375',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'ssh endpoint': {
        ctxhost: 'ssh://host',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'fd endpoint': {
        ctxhost: 'fd://',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'SkipTLSVerify true': {
        ctxhost: PIPE,
        ctxskip: 'true',
        info: 'docker-desktop|linux|Docker Desktop',
      },
      'info other name': { ctxhost: PIPE, info: 'other|linux|Docker Desktop' },
      'info other OS': { ctxhost: PIPE, info: 'docker-desktop|linux|Ubuntu' },
      'info other type': {
        ctxhost: PIPE,
        info: 'docker-desktop|windows|Docker Desktop',
      },
      'info unavailable': { ctxhost: PIPE, info: null },
    })) {
      for (const action of ['db', 'stop']) {
        const r = await refused(
          [action],
          owned({ ...wsl, ...patch }),
          {},
          `${action}: ${name}`,
        );
        assert.match(
          r.stderr,
          /Docker context must use a local unix socket/,
          name,
        );
      }
    }
  });
});
