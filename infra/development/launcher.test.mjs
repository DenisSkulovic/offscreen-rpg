// scripts/dev.sh against stub docker/pnpm executables: records argv and the environment the
// child sees. No daemon, no package manager, no network.
import assert from 'node:assert/strict';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { setup } from './config.mjs';

const repo = join(dirname(fileURLToPath(import.meta.url)), '../..');
let tree;
let bin;
let receipts;

function stub(name, body) {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
}

before(() => {
  tree = mkdtempSync(join(tmpdir(), 'offscreen-dev-launcher-'));
  bin = join(tree, 'bin');
  receipts = join(bin, 'receipts.log');
  mkdirSync(bin);
  mkdirSync(join(tree, 'scripts'));
  mkdirSync(join(tree, 'infra/development'), { recursive: true });
  mkdirSync(join(tree, 'apps/api'), { recursive: true });
  mkdirSync(join(tree, 'apps/web'), { recursive: true });
  mkdirSync(join(tree, 'packages/foundation/db/dist/src/migrations'), {
    recursive: true,
  });
  copyFileSync(join(repo, 'scripts/dev.sh'), join(tree, 'scripts/dev.sh'));
  copyFileSync(
    join(repo, 'infra/development/config.mjs'),
    join(tree, 'infra/development/config.mjs'),
  );
  writeFileSync(join(tree, 'compose.yaml'), 'services: {}\n');
  // The "migration CLI" reports which database variables it received.
  writeFileSync(
    join(tree, 'packages/foundation/db/dist/src/migrations/cli.js'),
    `require('node:fs').appendFileSync(${JSON.stringify(receipts)}, 'MIGRATE ' + Object.keys(process.env).filter((k) => /^(DATABASE_URL|DB_|BETTER|GITHUB|API_|PORT)/.test(k)).sort().join(',') + '\\n');`,
  );
  setup(tree, { context: 'ctx', webPort: '3100', postgresPort: '15432' });
  stub(
    'docker',
    `echo "docker $*" >> "$(dirname "$0")/receipts.log"
case " $* " in
  *" ps "*) echo "${'a'.repeat(12)}" ;;
  *" inspect "*) cat "$(dirname "$0")/health" ;;
  *" port "*) cat "$(dirname "$0")/port" ;;
esac`,
  );
  stub(
    'pnpm',
    `echo "pnpm $* [PORT=\${PORT:-} DATABASE_URL=\${DATABASE_URL:+set} SECRET=\${BETTER_AUTH_SECRET:+set}]" >> "$(dirname "$0")/receipts.log"`,
  );
});
after(() => rmSync(tree, { recursive: true, force: true }));

function run(args, { health = 'healthy', port = '127.0.0.1:15432' } = {}) {
  writeFileSync(receipts, '');
  writeFileSync(join(bin, 'health'), `${health}\n`);
  writeFileSync(join(bin, 'port'), `${port}\n`);
  const nodeDir = dirname(process.execPath);
  const result = spawnSync('bash', [join(tree, 'scripts/dev.sh'), ...args], {
    env: {
      PATH: `${bin}:${nodeDir}:/usr/bin:/bin`,
      HOME: tree,
      // Ambient variables that must never reach a role.
      DATABASE_URL: 'ambient',
      DOCKER_HOST: 'ambient',
      COMPOSE_PROJECT_NAME: 'ambient',
      BETTER_AUTH_SECRET: 'ambient',
    },
    encoding: 'utf8',
  });
  return { ...result, log: readFileSync(receipts, 'utf8') };
}

test('db and stop use the explicit context, project, file and env-file; stop keeps data', () => {
  for (const action of ['db', 'stop']) {
    const { status, log } = run([action]);
    assert.equal(status, 0);
    assert.match(
      log,
      /^docker --context ctx compose --project-name offscreen-[0-9a-f]{16} --project-directory /,
    );
    assert.match(log, /--env-file .*\.env\.compose -f .*compose\.yaml /);
    assert.doesNotMatch(log, /down|-v\b/);
  }
  assert.match(run(['db']).log, / up -d --wait postgres\n$/);
  assert.match(run(['stop']).log, / stop postgres\n$/);
});

test('migrate hands the migrator only its three database variables, after the health checks', () => {
  const { status, log, stderr } = run(['migrate']);
  assert.equal(status, 0, log + stderr);
  assert.match(log, /pnpm --filter @offscreen\/db build/);
  const line = log.split('\n').find((entry) => entry.startsWith('MIGRATE '));
  assert.equal(
    line,
    'MIGRATE DATABASE_URL,DB_MIGRATE_EXPECTED_DATABASE,DB_MIGRATE_EXPECTED_ROLE',
  );
  assert.doesNotMatch(log, /ambient/);
});

test('migrate refuses before building when the database is unhealthy or on another port', () => {
  for (const env of [{ health: 'starting' }, { port: '127.0.0.1:9999' }]) {
    const { status, log, stderr } = run(['migrate'], env);
    assert.notEqual(status, 0);
    assert.doesNotMatch(log, /pnpm/);
    assert.doesNotMatch(log, /MIGRATE/);
    assert.match(stderr, /PostgreSQL/);
  }
});

test('api gets runtime and auth variables; web gets neither database nor auth', () => {
  const api = run(['api']);
  assert.equal(api.status, 0, api.stderr);
  assert.match(api.log, /pnpm run dev \[PORT= DATABASE_URL=set SECRET=set\]/);
  const web = run(['web']);
  assert.equal(web.status, 0, web.stderr);
  assert.match(
    web.log,
    /pnpm run dev --port 3100 \[PORT=3100 DATABASE_URL= SECRET=\]/,
  );
});

test('dev builds dependencies once then starts both applications without credentials', () => {
  const { status, log, stderr } = run(['dev']);
  assert.equal(status, 0, log + stderr);
  assert.match(
    log,
    /pnpm exec turbo run build --filter=@offscreen\/api\^\.\.\. --filter=@offscreen\/web\^\.\.\./,
  );
  assert.match(
    log,
    /pnpm --parallel --filter @offscreen\/api --filter @offscreen\/web run dev:host \[PORT= DATABASE_URL= SECRET=\]/,
  );
});

test('an unknown action, missing configuration and a bad sentinel are refused without side effects', () => {
  assert.notEqual(run(['bogus']).status, 0);
  writeFileSync(join(tree, '.env.web'), 'PORT=1\n', { mode: 0o600 });
  const refused = run(['web']);
  assert.notEqual(refused.status, 0);
  assert.equal(refused.log, '');
  assert.doesNotMatch(refused.stderr, /ambient|PORT=1/);
});
