/**
 * Regression for the Drizzle node-postgres top-level transaction. Runs against both
 * installed module formats (CJS and ESM) with an injected client; no PostgreSQL.
 * Guards the repository's version-exact pnpm patch of drizzle-orm.
 */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

const load = createRequire(__filename);
const { Pool } = load('pg');
const driverDir = dirname(load.resolve('drizzle-orm/node-postgres'));

type Drizzle = (
  pool: unknown,
  config: { logger: false },
) => {
  transaction(
    run: (tx: { execute(q: unknown): Promise<unknown> }) => Promise<string>,
  ): Promise<string>;
};
const formats: Array<
  [
    string,
    () => Promise<{
      drizzle: Drizzle;
      sql: unknown;
      TransactionRollbackError: new () => Error;
    }>,
  ]
> = [
  [
    'cjs',
    async () => ({
      drizzle: load('drizzle-orm/node-postgres').drizzle,
      sql: load('drizzle-orm').sql,
      TransactionRollbackError: load('drizzle-orm').TransactionRollbackError,
    }),
  ],
  [
    'esm',
    async () => {
      const root = join(driverDir, '..');
      const driver = await import(
        pathToFileURL(join(driverDir, 'index.js')).href
      );
      const core = await import(pathToFileURL(join(root, 'index.js')).href);
      return {
        drizzle: driver.drizzle,
        sql: core.sql,
        TransactionRollbackError: core.TransactionRollbackError,
      };
    },
  ],
];

type Options = {
  failBegin?: boolean;
  failRollback?: boolean;
  failCommit?: boolean;
  commitTag?: string;
  failCallback?: unknown;
  emitClientError?: boolean;
};

async function run(load: (typeof formats)[number][1], options: Options = {}) {
  const { drizzle, sql, TransactionRollbackError } = await load();
  const commands: string[] = [];
  const releases: boolean[] = [];
  let callbacks = 0;
  let listenersDuringCallback = -1;
  const client = new EventEmitter() as EventEmitter & Record<string, unknown>;
  client.query = async (q: string | { text: string }) => {
    const command = (typeof q === 'string' ? q : q.text)
      .trim()
      .toUpperCase()
      .split(/\s+/)[0]!;
    commands.push(command);
    if (command === 'BEGIN' && options.failBegin) {
      throw new Error('begin');
    }
    if (command === 'ROLLBACK' && options.failRollback) {
      throw new Error('rollback');
    }
    if (command === 'COMMIT' && options.failCommit) {
      throw new Error('commit');
    }
    const tag =
      command === 'COMMIT' && options.commitTag ? options.commitTag : command;
    return { command: tag, rows: [], rowCount: 0, fields: [], oid: 0 };
  };
  client.release = (discard?: unknown) => releases.push(Boolean(discard));
  const pool = new Pool({ max: 1 });
  pool.connect = async () => client;
  let outcome: { value?: string; error?: unknown };
  try {
    const value = await drizzle(pool, { logger: false }).transaction(
      async (tx) => {
        callbacks++;
        listenersDuringCallback = client.listenerCount('error');
        await tx.execute(
          (sql as (s: TemplateStringsArray) => unknown)`select 1`,
        );
        if (options.emitClientError) {
          client.emit('error', new Error('socket'));
        }
        if ('failCallback' in options) {
          throw options.failCallback;
        }
        return 'ok';
      },
    );
    outcome = { value };
  } catch (error) {
    outcome = { error };
  } finally {
    await pool.end();
  }
  return {
    commands,
    releases,
    callbacks,
    listenersDuringCallback,
    outcome,
    listenersAfter: client.listenerCount('error'),
    TransactionRollbackError,
  };
}

for (const [format, load] of formats) {
  test(`${format}: success commits once and returns the connection`, async () => {
    const r = await run(load);
    assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'COMMIT']);
    assert.equal(r.outcome.value, 'ok');
    assert.deepEqual(r.releases, [false]);
    assert.equal(r.listenersDuringCallback, 1);
    assert.equal(r.listenersAfter, 0);
  });

  test(`${format}: BEGIN failure skips the callback, rolls nothing back and destroys the connection`, async () => {
    const r = await run(load, { failBegin: true });
    assert.deepEqual(r.commands, ['BEGIN']);
    assert.equal(r.callbacks, 0);
    assert.deepEqual(r.releases, [true]);
    assert.match(String((r.outcome.error as Error).message), /begin/);
  });

  test(`${format}: callback failure rolls back, preserves the original error and reuses the connection`, async () => {
    const original = new Error('callback');
    const r = await run(load, { failCallback: original });
    assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'ROLLBACK']);
    assert.equal(r.outcome.error, original);
    assert.deepEqual(r.releases, [false]);
  });

  test(`${format}: non-Error callback throw (undefined) is preserved`, async () => {
    const r = await run(load, { failCallback: undefined });
    assert.ok('error' in r.outcome);
    assert.equal(r.outcome.error, undefined);
    assert.deepEqual(r.releases, [false]);
  });

  test(`${format}: failed ROLLBACK does not mask the callback error and destroys the connection`, async () => {
    const original = new Error('callback');
    const r = await run(load, { failCallback: original, failRollback: true });
    assert.equal(r.outcome.error, original);
    assert.deepEqual(r.releases, [true]);
  });

  test(`${format}: COMMIT failure is not followed by ROLLBACK, keeps the primary error and destroys the connection`, async () => {
    const r = await run(load, { failCommit: true });
    assert.deepEqual(r.commands, ['BEGIN', 'SELECT', 'COMMIT']);
    assert.match(String((r.outcome.error as Error).message), /commit/);
    assert.deepEqual(r.releases, [true]);
  });

  test(`${format}: a ROLLBACK command tag from COMMIT is a rejected abort, not success`, async () => {
    const r = await run(load, { commitTag: 'ROLLBACK' });
    assert.ok(r.outcome.error instanceof r.TransactionRollbackError);
    assert.deepEqual(r.releases, [false]);
  });

  test(`${format}: an unexpected COMMIT tag is not success and destroys the connection`, async () => {
    const r = await run(load, { commitTag: 'SELECT' });
    assert.ok(r.outcome.error instanceof Error);
    assert.deepEqual(r.releases, [true]);
  });

  test(`${format}: a client error between statements prevents COMMIT and reuse`, async () => {
    const r = await run(load, { emitClientError: true });
    assert.deepEqual(r.commands, ['BEGIN', 'SELECT']);
    assert.match(String((r.outcome.error as Error).message), /socket/);
    assert.deepEqual(r.releases, [true]);
  });
}
