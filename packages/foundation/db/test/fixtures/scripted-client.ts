import { Client } from 'pg';

import {
  scriptedDatabase,
  type ExpectedStatement,
} from '../../src/testing/index.js';
import { spyOnQuery } from './pg-calls.js';

/** A pg Client that never connects and answers from the script. */
export async function scriptedClient(expected: readonly ExpectedStatement[]) {
  const { db, statements } = scriptedDatabase(expected);
  const server = await db.$client.connect();
  const client = new Client();
  spyOnQuery(server.query.bind(server), client);
  return { client, statements };
}
