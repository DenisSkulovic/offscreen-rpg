import type { TestContext } from 'node:test';
import { Client } from 'pg';

import {
  scriptedDatabase,
  type ExpectedStatement,
} from '../../src/testing/index.js';

/** A pg Client that never connects and answers from the script. */
export async function scriptedClient(
  t: TestContext,
  expected: readonly ExpectedStatement[],
) {
  const { db, statements } = scriptedDatabase(expected);
  const server = await db.$client.connect();
  const client = new Client();
  t.mock.method(client, 'query', server.query.bind(server));
  return { client, statements };
}
