// Test hook on pooled clients: really send COMMIT, then kill that socket before the
// server's acknowledgement can be read. Only the transaction that sent `marker` is hit.
import type { Database } from '@offscreen/db';
import type { Pool, PoolClient } from 'pg';

type Wired = PoolClient & {
  processID: number;
  connection: { stream: { destroy(): void } };
};

export function loseCommitAcknowledgement(
  db: Database['db'],
  marker: string,
): { killedPid: () => number | undefined } {
  const pool = (db as Database['db'] & { $client: Pool }).$client;
  const hooked = new WeakSet<PoolClient>();
  let killed: number | undefined;
  pool.on('acquire', (acquired) => {
    const client = acquired as Wired;
    if (hooked.has(client)) {
      return;
    }
    hooked.add(client);
    const query = client.query.bind(client) as (...args: unknown[]) => unknown;
    let armed = false;
    client.query = ((...args: unknown[]) => {
      const first = args[0] as string | { text: string };
      const text = typeof first === 'string' ? first : first.text;
      if (text.includes(marker)) {
        armed = true;
      }
      const sent = query(...args);
      if (armed && killed === undefined && /^commit$/i.test(text.trim())) {
        // node-postgres has written the message by the time `query` returns.
        killed = client.processID;
        client.connection.stream.destroy();
      }
      return sent;
    }) as PoolClient['query'];
  });
  return { killedPid: () => killed };
}
