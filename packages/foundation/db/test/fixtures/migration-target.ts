import type { Client } from 'pg';

import { scriptedDatabase } from '../../src/testing/index.js';
import type { ExpectedStatement } from '../../src/testing/index.js';
import { spyOnConnect, spyOnEnd, spyOnQuery } from './pg-calls.js';

/**
 * A migration target that answers only `expected`. `connected` is each client that connected;
 * `reach` rejects a connection instead.
 */
export async function scriptedTarget(
  expected: readonly ExpectedStatement[],
  reach: () => Promise<void>,
) {
  const { db, statements } = scriptedDatabase(expected);
  const server = await db.$client.connect();
  const connected: Client[] = [];
  const connect = spyOnConnect(function (this: Client) {
    connected.push(this);
    return reach();
  });
  spyOnQuery(server.query.bind(server));
  return { statements, connect, connected, end: spyOnEnd() };
}
