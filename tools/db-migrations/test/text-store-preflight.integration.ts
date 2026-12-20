// Specification test of the read-only text store preflight (src/text-store-preflight.ts) on a real PostgreSQL,
// on the legacy fixtures of the 0027 suite. Only the disposable instance of DB_TEST_ADMIN_URL is touched.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import {
  assertReadOnly,
  preflight,
  type Mode,
} from '../src/text-store-preflight';
import {
  historyCopy,
  clone,
  dataCases,
  legacy,
  migrate,
  provision,
  scalar,
  teardown,
  withClient,
  type Clone,
  type Seed,
} from './text-store-fixture';

let seed: Seed;
before(async () => {
  seed = await provision();
});
after(teardown);

async function report(target: Clone, mode: Mode) {
  const opened = createDatabase(
    readDatabaseConfig({ DATABASE_URL: target.runtimeUrl, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  try {
    return await preflight(opened.db, mode);
  } finally {
    await opened.close();
  }
}

function command(target: Clone, mode: string) {
  return spawnSync(
    process.execPath,
    [path.resolve(__dirname, '../src/text-store-preflight.js'), mode],
    {
      env: { ...process.env, TEXT_STORE_PREFLIGHT_URL: target.runtimeUrl },
      encoding: 'utf8',
    },
  );
}

test('before: a clean seed reports zero on every check and exits 0', async () => {
  const target = await clone('pf-clean');
  const result = await report(target, 'before');
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.ok(result.lines.every((line) => line.endsWith(': 0')));
  const run = command(target, 'before');
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /result: ok/);
});

for (const c of dataCases(() => seed)) {
  test(`before: reports ${c.check} and is not ok`, async () => {
    const target = await clone(`pf-${c.name}`);
    await legacy(target, c.violate);
    const result = await report(target, 'before');
    assert.equal(result.ok, false);
    assert.ok(
      result.lines.includes(`${c.check}: 1`),
      `${c.check} not counted: ${result.lines.join(' | ')}`,
    );
    assert.equal(command(target, 'before').status, 1);
  });
}

test('before: refuses a migrated database, after: refuses a legacy one', async () => {
  const legacyTarget = await clone('pf-wrong-after');
  const refused = await report(legacyTarget, 'after');
  assert.equal(refused.ok, false);
  assert.match(refused.lines.join(), /use mode before/);
  assert.equal(command(legacyTarget, 'after').status, 1);
});

let migrated: Clone;

test('after: every stored text decodes and digest-checks; counts only', async () => {
  migrated = await clone('pf-after');
  await migrate(migrated, historyCopy('preflight-0026', {}));
  const result = await report(migrated, 'after');
  assert.equal(result.ok, true, result.lines.join('\n'));
  const total = result.lines.find((line) => line.startsWith('total:'));
  assert.match(
    total ?? '',
    /present [1-9]\d*, erased [1-9]\d*, missing 0, corrupt 0/,
  );
  const run = command(migrated, 'after');
  assert.equal(run.status, 0, run.stderr);
  // Counts only: no digest, id or text reaches the output.
  assert.doesNotMatch(run.stdout, /[0-9a-f]{8}-[0-9a-f]{4}|[0-9a-f]{40}/);
  const before = await report(migrated, 'before');
  assert.equal(before.ok, false);
  assert.match(before.lines.join(), /use mode after/);
});

test('after: one damaged frame is exactly one corrupt text and a non-zero exit', async () => {
  const target = await clone('pf-damaged');
  await migrate(target, historyCopy('preflight-0026', {}));
  const id = await scalar(
    target.superUrl,
    `SELECT t.id::text AS v FROM stored_text t WHERE t.scope_id = '${seed.s1.id}' AND t.erased_at IS NULL
       AND t.byte_length > 0 AND NOT EXISTS (SELECT 1 FROM stored_text d WHERE d.base_id = t.id) LIMIT 1`,
  );
  assert.ok(id);
  await withClient(target.superUrl, async (client) => {
    await client.query('SET session_replication_role = replica');
    const damaged = await client.query(
      'UPDATE stored_text SET payload = overlay(payload placing $2::bytea from 1 for 1) WHERE id = $1',
      [id, Buffer.from([0xff])],
    );
    assert.equal(damaged.rowCount, 1);
  });
  const result = await report(target, 'after');
  assert.equal(result.ok, false);
  assert.match(result.lines.join(), /total: .*corrupt 1$/m);
  assert.equal(command(target, 'after').status, 1);
});

test('it refuses a session that is not a read only transaction', async () => {
  const target = migrated;
  const opened = createDatabase(
    readDatabaseConfig({ DATABASE_URL: target.runtimeUrl, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  try {
    await assert.rejects(
      opened.db.transaction((tx) => assertReadOnly(tx)),
      /not read only/,
    );
  } finally {
    await opened.close();
  }
});
