// Test hooks on pooled clients. The commit hooks are armed by the transaction
// that sends `marker`.
// `loseCommitAcknowledgement` really sends COMMIT, then kills that socket before
// the server's acknowledgement can be read. `rollBackAtCommit` first aborts the
// transaction with a failing statement whose error it swallows, so the server
// answers COMMIT with ROLLBACK.
import type { Database } from '@offscreen/db';
import type { PoolClient } from 'pg';

type Wired = PoolClient & {
  processID: number;
  connection: { stream: { destroy(): void } };
};

type Query = (...args: unknown[]) => unknown;

const isWired = (client: PoolClient): client is Wired => {
  const connection: unknown = Reflect.get(client, 'connection');
  const stream: unknown =
    typeof connection === 'object' && connection !== null
      ? Reflect.get(connection, 'stream')
      : undefined;
  return (
    typeof Reflect.get(client, 'processID') === 'number' &&
    typeof stream === 'object' &&
    stream !== null &&
    typeof Reflect.get(stream, 'destroy') === 'function'
  );
};

/** The statement text of a `query` call's first argument: a string or `{ text }`. */
function statementText(first: unknown): string {
  if (typeof first === 'string') {
    return first;
  }
  const text: unknown =
    typeof first === 'object' && first !== null
      ? Reflect.get(first, 'text')
      : undefined;
  return typeof text === 'string' ? text : '';
}

/** `client.query` bound to its client, callable with any arguments pg accepts. */
const queryOf = (client: PoolClient): Query => {
  const original: unknown = Reflect.get(client, 'query');
  if (typeof original !== 'function') {
    throw new TypeError('a pg client always has a query method');
  }
  return (...args) => {
    const result: unknown = Reflect.apply(original, client, args);
    return result;
  };
};

/** Replaces `client.query`; pg's overloaded signature has no function literal that satisfies it. */
const hookQuery = (client: PoolClient, replacement: Query): void => {
  Object.defineProperty(client, 'query', {
    value: replacement,
    configurable: true,
    writable: true,
  });
};

function onCommit(
  db: Database['db'],
  marker: string,
  atCommit: (client: Wired, query: Query, args: unknown[]) => unknown,
) {
  const pool = db.$client;
  const hooked = new WeakSet<PoolClient>();
  let fired = false;
  pool.on('acquire', (acquired) => {
    if (hooked.has(acquired) || !isWired(acquired)) {
      return;
    }
    const client = acquired;
    hooked.add(client);
    const query = queryOf(client);
    let armed = false;
    hookQuery(client, (...args) => {
      const text = statementText(args[0]);
      if (text.includes(marker)) {
        armed = true;
      }
      if (armed && !fired && /^commit$/i.test(text.trim())) {
        fired = true;
        return atCommit(client, query, args);
      }
      return query(...args);
    });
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
    try {
      await query('select 1 / 0');
    } catch {
      // the failed statement is the point: it aborts the transaction
    }
    return query(...args);
  });
}

/**
 * Record the text of every data statement sent through `db` until `stop()`;
 * transaction control (BEGIN, COMMIT, ROLLBACK) is left out.
 */
export function recordStatements(db: Database['db']): {
  statements: string[];
  stop(): void;
} {
  const pool = db.$client;
  const statements: string[] = [];
  let recording = true;
  const hooked = new WeakSet<PoolClient>();
  const listener = (acquired: PoolClient) => {
    if (hooked.has(acquired)) {
      return;
    }
    hooked.add(acquired);
    const query = queryOf(acquired);
    hookQuery(acquired, (...args) => {
      const text = statementText(args[0]);
      if (recording && !/^(begin|commit|rollback)\b/i.test(text.trim())) {
        statements.push(text);
      }
      return query(...args);
    });
  };
  pool.on('acquire', listener);
  return {
    statements,
    stop() {
      recording = false;
      pool.off('acquire', listener);
    },
  };
}
