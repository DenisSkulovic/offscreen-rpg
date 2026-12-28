import { sql } from 'drizzle-orm';
import { DatabaseError } from 'pg';
import type { PoolClient } from 'pg';
import { expect, test } from 'vitest';

import {
  spyOnFailingQuery,
  spyOnPoolConnect,
} from '../../test/fixtures/pg-calls.js';
import { allOf, serverRefusal } from '../../test/fixtures/server-refusal.js';
import { CleaningClient } from './cleaning.client.js';
import { readDatabaseConfig } from './database-config.rules.js';
import { createDatabase } from './database.module.js';

// Nothing here reaches a database: pg's own connect and query are replaced.
const CONFIG = readDatabaseConfig({
  DATABASE_URL: 'postgresql://u:p@127.0.0.1:1/x',
});
const PRIVATE = 'private words';
const STATEMENT = `
  SELECT
    $1
`;

/** A database whose every query fails with `failure`. */
function failingDatabase(failure: Error) {
  spyOnPoolConnect();
  spyOnFailingQuery(failure);
  return createDatabase(CONFIG, () => undefined).db;
}

/** What `asked` is refused with. */
function reason(asked: Promise<unknown>): Promise<unknown> {
  return asked.then(
    () => undefined,
    (error: unknown) => error,
  );
}

/** The ways in which pg takes a query, each of which tells a failure in its own way. */
const CALLS: readonly [string, (connection: PoolClient) => Promise<unknown>][] =
  [
    ['a promise', (connection) => connection.query(STATEMENT, [PRIVATE])],
    [
      'a callback',
      (connection) =>
        new Promise((_, reject) => {
          connection.query(STATEMENT, [PRIVATE], reject);
        }),
    ],
    [
      'a callback in the query',
      (connection) =>
        new Promise((_, reject) => {
          const asked = {
            text: STATEMENT,
            values: [PRIVATE],
            callback: reject,
          };
          Promise.resolve(connection.query(asked)).catch(reject);
        }),
    ],
    [
      'a submittable',
      (connection) =>
        new Promise((_, reject) => {
          connection.query({ submit: () => undefined, handleError: reject });
        }),
    ],
  ];

test.each(CALLS)(
  'DB-67 DB-68 a refused query asked with %s gives an error with the server code and names, and none of the words',
  async (_, ask) => {
    const db = failingDatabase(serverRefusal(PRIVATE));
    const connection = await db.$client.connect();

    const failure = await reason(ask(connection));

    connection.release();
    expect(failure).toBeInstanceOf(DatabaseError);
    expect(failure).toMatchObject({
      code: '23514',
      severity: 'ERROR',
      constraint: 'story_text_check',
      table: 'story_text',
      column: 'body',
    });
    expect(allOf(failure)).not.toContain(PRIVATE);
  },
);

test('DB-67 the error of a failed statement of the client keeps the statement and none of its values', async () => {
  const db = failingDatabase(serverRefusal(PRIVATE));

  const failure = await reason(
    db.execute(sql`
  SELECT
    ${PRIVATE}
`),
  );

  expect(failure).toMatchObject({ params: [], cause: { code: '23514' } });
  expect(failure).toHaveProperty(
    'message',
    expect.stringMatching(/^Failed query:\s+SELECT\s+\$1\s*$/),
  );
  expect(allOf(failure)).not.toContain(PRIVATE);
});

test('DB-67 a running program gets none of the text that was raised, with its detail and hint', async () => {
  spyOnFailingQuery(serverRefusal(PRIVATE, 'P0001'));

  const failure = await reason(new CleaningClient().query(STATEMENT));

  expect(failure).toHaveProperty('message', 'database error P0001');
  expect(allOf(failure)).not.toContain(PRIVATE);
});

test.each([
  new Error('Connection terminated unexpectedly'),
  Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }),
])(
  'DB-71 a connection that ends by itself says so to who listens: $message',
  (lost) => {
    const client = new CleaningClient();
    const heard: unknown[] = [];
    client.on('error', (error) => heard.push(error));

    client.emit('error', lost);

    expect(heard).toStrictEqual([lost]);
    expect(lost).toHaveProperty('code', 'CONNECTION_LOST');
  },
);

test('DB-68 DB-71 a server that ends a connection keeps its own code', () => {
  const client = new CleaningClient();
  client.on('error', () => undefined);
  const ended = serverRefusal(PRIVATE, '25P04');

  client.emit('error', ended);

  expect(ended.code).toBe('25P04');
});
