// The removal of what expired and its command, over real PostgreSQL. A case that puts a trigger on
// the store takes it away again.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { text } from 'node:stream/consumers';
import { sql as raw } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { test } from 'vitest';
import { z } from 'zod';
import { SessionRepository } from '../../src/session/session.repository.js';
import { SENTINEL } from '../fixtures/github.js';
import {
  count,
  runtimeStore,
  sql,
  testStore,
  useNativeStore,
} from './fixture.js';

const COMMAND = resolve(
  import.meta.dirname,
  '../../dist/src/clear-expired.entry.js',
);

useNativeStore(() => undefined);

/** Runs the built command in a process of its own, with the database address alone. */
async function clearExpired(url = testStore().urls.runtime) {
  const child = spawn(process.execPath, [COMMAND], {
    timeout: 8000,
    env: { DATABASE_URL: url },
  });
  const [stdout, stderr] = await Promise.all([
    text(child.stdout),
    text(child.stderr),
    once(child, 'close'),
  ]);
  return {
    status: child.exitCode,
    stdout: stdout.trim(),
    stderr: stderr.trim(),
  };
}

async function expired(table: string): Promise<number> {
  return await count(
    `SELECT count(*)::int AS n FROM ${table} WHERE expires_at < now()`,
  );
}

/** This many expired rows of each table, among 5,000 in all. */
async function insertExpiring(expiredRows: number): Promise<void> {
  await sql('DELETE FROM session');
  await sql('DELETE FROM verification');
  await sql(`
  INSERT INTO
    "user" (id, name, email)
  VALUES
    ('owner', 'Ada', 'ada@example.test')
  ON CONFLICT (id) DO NOTHING
`);
  const rows = `
  SELECT
    'bulk-' || n AS id,
    now() + (CASE WHEN n <= ${String(expiredRows)} THEN -1 ELSE 1 END) * interval '1 day' AS expires_at
  FROM
    generate_series(1, 5000) AS n
`;
  await sql(
    `
  INSERT INTO
    session (id, token, expires_at, user_id, updated_at)
  SELECT
    bulk.id,
    bulk.id,
    bulk.expires_at,
    'owner',
    now()
  FROM
    (${rows}) AS bulk
`,
  );
  await sql(
    `
  INSERT INTO
    verification (id, identifier, value, expires_at, updated_at)
  SELECT
    bulk.id,
    bulk.id,
    'x',
    bulk.expires_at,
    now()
  FROM
    (${rows}) AS bulk
`,
  );
  await sql('ANALYZE session');
  await sql('ANALYZE verification');
}

test('AN-51 AN-52 AN-111 the command deletes everything expired, says how much and ends', async () => {
  await insertExpiring(250);

  const result = await clearExpired();

  assert.deepEqual(result, {
    status: 0,
    stdout: JSON.stringify({ sessions: 250, states: 250 }),
    stderr: '',
  });
  assert.equal(await expired('session'), 0);
  assert.equal(await expired('verification'), 0);
  assert.equal(await count('SELECT count(*)::int AS n FROM session'), 4750);
});

test('AN-84 a command that cannot delete says the code alone and fails, and the next one removes the rows', async () => {
  await insertExpiring(3);
  await sql(
    `CREATE FUNCTION fault() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION '${SENTINEL}'; END $$`,
  );
  await sql(
    'CREATE TRIGGER fault BEFORE DELETE ON session FOR EACH ROW EXECUTE FUNCTION fault()',
  );

  const failed = await clearExpired();
  await sql('DROP FUNCTION fault() CASCADE');

  assert.deepEqual(failed, {
    status: 1,
    stdout: '',
    stderr: 'clear expired sign-ins failed: P0001',
  });
  assert.equal(await expired('session'), 3);
  assert.equal((await clearExpired()).status, 0);
  assert.equal(await expired('session'), 0);
});

test('AN-84 a command without a database address fails and says so in one line', async () => {
  const result = await clearExpired('');

  assert.deepEqual(result, {
    status: 1,
    stdout: '',
    stderr: 'clear expired sign-ins failed: unknown',
  });
});

const planRow = z.object({ 'QUERY PLAN': z.string() });

test('AN-109 a batch takes at most 100 rows, found by their index, and passes a row that is held', async () => {
  await insertExpiring(102);
  const { db } = runtimeStore();
  const plans: string[] = [];
  const run = db.execute.bind(db);
  // The same database, which also keeps the plan of every statement that it runs.
  const explaining = Object.assign(db, {
    execute: async (statement: SQL) => {
      const { rows } = await run(raw`EXPLAIN ${statement}`);
      plans.push(rows.map((row) => planRow.parse(row)['QUERY PLAN']).join());
      return await run(statement);
    },
  });
  const repository = new SessionRepository(explaining);
  const before = new Date();
  const deleted: number[] = [];

  // Another run that has not committed yet holds its row like this.
  await runtimeStore().db.transaction(async (tx) => {
    await tx.execute(
      raw`SELECT id FROM session WHERE id = 'bulk-1' FOR UPDATE`,
    );
    deleted.push(await repository.deleteExpiredSessions(before));
    deleted.push(await repository.deleteExpiredSessions(before));
    deleted.push(await repository.deleteExpiredStates(before));
  });

  assert.deepEqual(deleted, [100, 1, 100]);
  assert.equal(await expired('session'), 1);
  assert.match(plans[0] ?? '', /session_expiresAt_idx/);
  assert.match(plans[2] ?? '', /verification_expiresAt_idx/);
});
