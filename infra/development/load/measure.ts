// The part of `pnpm dev:load` (DEV-71) that fills the database and plans what was recorded.
// `measure.sh` starts the server and records; usage: node measure.ts <jsonlog of the tests>
import { readFile } from 'node:fs/promises';
import process from 'node:process';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { Client } from 'pg';
import type { ClientBase, QueryConfig } from 'pg';
import { refuseForeignServer } from './guard.ts';
import { readRecorded } from './recorded.ts';
import type { Recorded } from './recorded.ts';
import { shorten, toTable } from './report.ts';
import type { Measured } from './report.ts';
import { Values } from './values.ts';
import type { Bound } from './values.ts';

const RUNS = 5;
const LIMIT_MS = 30_000;

interface Timed extends Bound {
  readonly text: string;
  readonly ms: number;
  readonly rows: number;
}

await measure(process.argv[2] ?? '');

async function measure(log: string): Promise<void> {
  await refuseOtherServers();
  const statements = await readRecorded(log);
  const database = await createTestDatabase();
  try {
    console.error(`dev: filling the database at the design load`);
    await database.admin.query(
      await readFile(new URL('seed.sql', import.meta.url), 'utf8'),
    );
    await database.admin.query('VACUUM ANALYZE');
    const size = await database.admin.query<{ size: string }>(
      'SELECT pg_size_pretty(pg_database_size(current_database())) AS size',
    );
    console.error(`dev: planning ${String(statements.length)} statements`);
    /** Each statement that could not run, with the reason. */
    const failures: string[] = [];
    const timed = await timeAll(database, statements, failures);
    const measured = await planAll(database, timed, failures);
    console.log(toTable(measured));
    console.log(
      `\n${String(statements.length)} shapes of statement recorded, ${String(measured.length)} planned, database ${size.rows[0]?.size ?? '?'}.`,
    );
    const empty = timed.filter((one) => one.rows === 0 && one.unproven);
    console.log(
      `\nNo rows, with a value that is not from the load data, so the figures say little: ${String(empty.length)}.`,
    );
    for (const { text } of empty) {
      console.log(`- ${shorten(text)}`);
    }
    console.log(`\nNot planned: ${String(failures.length)}.`);
    for (const failure of failures) {
      console.log(`- ${failure}`);
    }
  } finally {
    await database.close();
  }
}

/** DEV-72, before anything is created on the server. */
async function refuseOtherServers(): Promise<void> {
  const client = new Client({
    connectionString: process.env.DB_TEST_ADMIN_URL,
  });
  await client.connect();
  try {
    const { rows } = await client.query<{ cluster_name: string }>(
      'SHOW cluster_name',
    );
    refuseForeignServer(rows[0]?.cluster_name ?? '', process.env.LOAD_SERVER);
  } finally {
    await client.end();
  }
}

/** Runs `run` in a transaction of its own that is undone, with a limit on each statement. */
async function rolledBack<R>(
  client: ClientBase,
  run: () => Promise<R>,
): Promise<R> {
  await client.query(
    `BEGIN; SET LOCAL statement_timeout = ${String(LIMIT_MS)}`,
  );
  try {
    return await run();
  } finally {
    await client.query('ROLLBACK');
  }
}

function toFailure(text: string, error: unknown): string {
  const reason = error instanceof Error ? error.message : 'unknown';
  return `${reason}: ${shorten(text)}`;
}

/** Binds each statement and times it as the application's login, undoing what it writes. */
async function timeAll(
  database: TestDatabase,
  statements: readonly Recorded[],
  failures: string[],
): Promise<readonly Timed[]> {
  const values = await Values.read(database.admin);
  const client = await database.openClient('runtime');
  const timed: Timed[] = [];
  for (const statement of statements) {
    const bound = await values.bind(statement);
    try {
      const times: number[] = [];
      let rows = 0;
      for (let run = 0; run < RUNS; run += 1) {
        await rolledBack(client, async () => {
          const start = performance.now();
          const answer = await client.query(statement.text, [...bound.values]);
          times.push(performance.now() - start);
          rows = answer.rowCount ?? 0;
        });
      }
      const ms = times.toSorted((a, b) => a - b)[Math.floor(RUNS / 2)] ?? 0;
      timed.push({ ...bound, text: statement.text, ms, rows });
    } catch (error) {
      failures.push(toFailure(statement.text, error));
    }
  }
  return timed;
}

/** PostgreSQL's own plan of one more run of each, with the same bound values. */
async function planAll(
  database: TestDatabase,
  timed: readonly Timed[],
  failures: string[],
): Promise<readonly Measured[]> {
  const { plans } = await database.planQueries(async (db) => {
    const client = await db.$client.connect();
    try {
      for (const { text, values } of timed) {
        // The pool's own deadline is shorter than the limit here; its typings omit this one.
        const query: QueryConfig & { readonly query_timeout: number } = {
          text,
          values: [...values],
          query_timeout: LIMIT_MS + 1000,
        };
        await rolledBack(client, () => client.query(query)).catch(
          (error: unknown) => {
            failures.push(toFailure(text, error));
          },
        );
      }
    } finally {
      client.release();
    }
  });
  const byText = new Map(plans.map((plan) => [plan.statement, plan]));
  return timed.flatMap((one) => {
    const plan = byText.get(one.text);
    return plan === undefined ? [] : [{ ...one, plan }];
  });
}
