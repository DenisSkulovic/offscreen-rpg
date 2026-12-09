// Test hooks on pooled clients, armed by the transaction that sends `marker`.
// `loseCommitAcknowledgement` really sends COMMIT, then kills that socket before
// the server's acknowledgement can be read. `rollBackAtCommit` first aborts the
// transaction with a failing statement whose error it swallows, so the server
// answers COMMIT with ROLLBACK.
import type { Database } from '@offscreen/db';
import type { Pool, PoolClient } from 'pg';

type Wired = PoolClient & {
  processID: number;
  connection: { stream: { destroy(): void } };
};

type Query = (...args: unknown[]) => Promise<unknown>;

function onCommit(
  db: Database['db'],
  marker: string,
  atCommit: (client: Wired, query: Query, args: unknown[]) => Promise<unknown>,
) {
  const pool = (db as Database['db'] & { $client: Pool }).$client;
  const hooked = new WeakSet<PoolClient>();
  let fired = false;
  pool.on('acquire', (acquired) => {
    const client = acquired as Wired;
    if (hooked.has(client)) {
      return;
    }
    hooked.add(client);
    const query = client.query.bind(client) as Query;
    let armed = false;
    client.query = ((...args: unknown[]) => {
      const first = args[0] as string | { text: string };
      const text = typeof first === 'string' ? first : first.text;
      if (text.includes(marker)) {
        armed = true;
      }
      if (armed && !fired && /^commit$/i.test(text.trim())) {
        fired = true;
        return atCommit(client, query, args);
      }
      return query(...args);
    }) as PoolClient['query'];
  });
}

export function loseCommitAcknowledgement(
  db: Database['db'],
  marker: string,
): { killedPid: () => number | undefined } {
  let killed: number | undefined;
  onCommit(db, marker, (client, query, args) => {
    const sent = query(...args);
    // node-postgres has written the message by the time `query` returns.
    killed = client.processID;
    client.connection.stream.destroy();
    return sent;
  });
  return { killedPid: () => killed };
}

export function rollBackAtCommit(db: Database['db'], marker: string): void {
  onCommit(db, marker, async (_client, query, args) => {
    await query('select 1 / 0').catch(() => undefined);
    return query(...args);
  });
}
