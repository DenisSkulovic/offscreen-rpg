import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseError, type PoolClient, type QueryResult } from 'pg';
import { NodePgTransaction, NodePgSession } from 'drizzle-orm/node-postgres';
import { PgDialect } from 'drizzle-orm/pg-core/dialect';
import type { ExtractTablesWithRelations } from 'drizzle-orm';
import {
  DatabaseAdmissionError,
  type AdmissionClock,
  type ReleasableClient,
} from '../../src/connection/admission';
import { createManagedClientRuntime } from '../../src/connection/managed-client';
import {
  DatabaseTransactionError,
  type JitterFn,
  MAX_TRANSACTION_ATTEMPTS,
} from '../../src/transaction/errors';
import {
  executeManagedTransaction,
  validateTransactionPolicy,
} from '../../src/transaction/execute';
import type { TransactionPolicy } from '../../src/transaction/policy';
import type { Transaction } from '../../src/transaction/types';

type QueryCall = {
  text: string;
  values?: unknown[];
};

type FakeQueryClient = ReleasableClient & {
  queries: QueryCall[];
  releases: number;
  discardCalls: number;
  handlers: Array<
    (call: QueryCall, index: number) => Promise<QueryResult> | QueryResult
  >;
  release(err?: Error | boolean): void;
  query(text: string, values?: unknown[]): Promise<QueryResult>;
};

function okResult(command: string): QueryResult {
  return { command, rowCount: 0, rows: [], oid: 0, fields: [] };
}

function pgDatabaseError(
  code: string,
  severity: string,
  message = 'postgres failure',
): DatabaseError {
  const error = new DatabaseError(message, message.length, 'error');
  error.severity = severity;
  error.code = code;
  return error;
}

function createFakeQueryClient(
  handlers: FakeQueryClient['handlers'] = [],
): FakeQueryClient {
  const client: FakeQueryClient = {
    queries: [],
    releases: 0,
    discardCalls: 0,
    handlers,
    release(err?: Error | boolean) {
      this.releases += 1;
      if (err === true) {
        this.discardCalls += 1;
      }
      if (err instanceof Error) {
        throw err;
      }
    },
    async query(text: string, values?: unknown[]): Promise<QueryResult> {
      const call: QueryCall =
        values === undefined ? { text } : { text, values };
      this.queries.push(call);
      const index = this.queries.length - 1;
      const handler = this.handlers[index];
      if (handler) {
        return await handler(call, index);
      }
      if (text.startsWith('BEGIN ISOLATION LEVEL')) {
        return okResult('BEGIN');
      }
      if (text.startsWith('SELECT set_config')) {
        return okResult('SELECT');
      }
      if (text === 'COMMIT') {
        return okResult('COMMIT');
      }
      if (text === 'ROLLBACK') {
        return okResult('ROLLBACK');
      }
      return okResult('SELECT');
    },
  };
  return client;
}

class FakeClock implements AdmissionClock {
  nowValue = 0;
  timers: Array<{ at: number; fn: () => void; handle: symbol }> = [];

  now = () => this.nowValue;

  setTimeout = (fn: () => void, delayMs: number) => {
    const handle = Symbol('timer');
    this.timers.push({ at: this.nowValue + delayMs, fn, handle });
    return handle;
  };

  clearTimeout = (handle: unknown) => {
    this.timers = this.timers.filter((timer) => timer.handle !== handle);
  };

  tick(ms: number) {
    this.nowValue += ms;
    const due = this.timers
      .filter((timer) => timer.at <= this.nowValue)
      .sort((a, b) => a.at - b.at);
    this.timers = this.timers.filter((timer) => timer.at > this.nowValue);
    for (const timer of due) {
      timer.fn();
    }
  }
}

function basePolicy(
  overrides: Partial<TransactionPolicy> = {},
): TransactionPolicy {
  return {
    name: 'worker.batch',
    workload: 'worker',
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 5_000,
    statementTimeoutMs: 4_000,
    lockTimeoutMs: 1_000,
    ...overrides,
  };
}

function directRuntime(client: FakeQueryClient, clock = new FakeClock()) {
  return createManagedClientRuntime<FakeQueryClient & PoolClient>({
    maxActive: 1,
    maxQueued: 0,
    acquireTimeoutMs: 5_000,
    clock,
    connect: async () => client as FakeQueryClient & PoolClient,
    end: async () => {},
  });
}

const fixedJitter: JitterFn = () => 25;

test('NodePgTransaction constructor compiles against Transaction alias', () => {
  type FullSchema = Record<string, never>;
  type Schema = ExtractTablesWithRelations<FullSchema>;
  const client = createFakeQueryClient();
  const dialect = new PgDialect();
  const session = new NodePgSession<FullSchema, Schema>(
    client as unknown as PoolClient,
    dialect,
    undefined,
    {},
  );
  const tx: Transaction = new NodePgTransaction<FullSchema, Schema>(
    dialect,
    session,
    undefined,
  );
  assert.equal(tx.constructor.name, 'NodePgTransaction');
});

test('BEGIN failure surfaces without rollback', async () => {
  const beginError = Object.assign(new Error('begin failed'), {
    code: '08006',
  });
  const client = createFakeQueryClient([
    async () => {
      throw beginError;
    },
  ]);
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'never',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'unavailable');
      return true;
    },
  );

  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 0);
  assert.equal(client.discardCalls, 1);
  assert.equal(client.releases, 1);
});

test('unexpected BEGIN command tag discards without rollback or callback', async () => {
  let callbackRan = false;
  const client = createFakeQueryClient([async () => okResult('SELECT')]);
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => {
        callbackRan = true;
        return 'never';
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'application');
      return true;
    },
  );

  assert.equal(callbackRan, false);
  assert.equal(client.discardCalls, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 0);
});

test('setup failure rolls back once without callback and normal release', async () => {
  let callbackRan = false;
  const setupError = new Error('set_config failed');
  const client = createFakeQueryClient([
    async () => okResult('BEGIN'),
    async () => {
      throw setupError;
    },
  ]);
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => {
        callbackRan = true;
        return 'never';
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.cause, setupError);
      return true;
    },
  );

  assert.equal(callbackRan, false);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 1);
  assert.equal(client.discardCalls, 0);
  assert.equal(client.releases, 1);
});

test('setup rollback failure discards and preserves setup error', async () => {
  const setupError = new Error('set_config failed');
  const rollbackError = new Error('rollback transport loss');
  const client = createFakeQueryClient([
    async () => okResult('BEGIN'),
    async () => {
      throw setupError;
    },
    async () => {
      throw rollbackError;
    },
  ]);
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'never',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.cause, setupError);
      return true;
    },
  );

  assert.equal(client.discardCalls, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 1);
});

test('setup rollback wrong tag discards and preserves setup error', async () => {
  const setupError = new Error('set_config failed');
  const client = createFakeQueryClient([
    async () => okResult('BEGIN'),
    async () => {
      throw setupError;
    },
    async () => okResult('COMMIT'),
  ]);
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'never',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.cause, setupError);
      return true;
    },
  );

  assert.equal(client.discardCalls, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 1);
});

test('BEGIN uses read-only isolation and set_config uses local timeouts', async () => {
  const client = createFakeQueryClient();
  const runtime = directRuntime(client);
  const policy = basePolicy({ readOnly: true, isolation: 'serializable' });

  await executeManagedTransaction(
    {
      withTransactionClient: runtime.withTransactionClient,
      onBackgroundError: () => {},
    },
    policy,
    async () => 'ok',
  );

  const beginQuery = client.queries[0];
  const timeoutQuery = client.queries[1];
  assert.ok(beginQuery);
  assert.ok(timeoutQuery);
  assert.match(
    beginQuery.text,
    /^BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY$/,
  );
  assert.match(
    timeoutQuery.text,
    /set_config\('statement_timeout', \$1, true\)/,
  );
  assert.match(timeoutQuery.text, /set_config\('lock_timeout', \$2, true\)/);
  assert.match(
    timeoutQuery.text,
    /set_config\('idle_in_transaction_session_timeout', \$3, true\)/,
  );
  assert.deepEqual(timeoutQuery.values, ['4000', '1000', '5000']);
  assert.equal(client.queries.at(-1)?.text, 'COMMIT');
});

test('callback rejection rolls back before surfacing error', async () => {
  const client = createFakeQueryClient();
  const runtime = directRuntime(client);
  const boom = new Error('callback failed');

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => {
        throw boom;
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.cause, boom);
      return true;
    },
  );

  assert.equal(client.queries.at(-1)?.text, 'ROLLBACK');
});

test('COMMIT constraint refusal rolls back once and does not retry', async () => {
  let attempts = 0;
  const constraint = pgDatabaseError('23505', 'ERROR', 'unique violation');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      throw constraint;
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        attempts += 1;
        return 'done';
      },
      fixedJitter,
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'constraint');
      assert.equal(error.cause, constraint);
      return true;
    },
  );

  assert.equal(attempts, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 1);
  assert.equal(client.discardCalls, 0);
});

test('COMMIT serialization refusal retries after confirmed rollback', async () => {
  let attempts = 0;
  let commitFailures = 0;
  const conflict = pgDatabaseError('40001', 'ERROR', 'serialization failure');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      commitFailures += 1;
      if (commitFailures === 1) {
        throw conflict;
      }
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  const result = await executeManagedTransaction(
    {
      withTransactionClient: runtime.withTransactionClient,
      onBackgroundError: () => {},
    },
    basePolicy({ retry: 'sql-only-conflicts' }),
    async () => {
      attempts += 1;
      return 'retried';
    },
    fixedJitter,
  );

  assert.equal(result, 'retried');
  assert.equal(attempts, 2);
  assert.ok(client.queries.filter((q) => q.text === 'ROLLBACK').length >= 1);
  assert.equal(client.discardCalls, 0);
});

test('COMMIT deadlock refusal retries after confirmed rollback', async () => {
  let attempts = 0;
  let commitFailures = 0;
  const deadlock = pgDatabaseError('40P01', 'ERROR', 'deadlock detected');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      commitFailures += 1;
      if (commitFailures === 1) {
        throw deadlock;
      }
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  const result = await executeManagedTransaction(
    {
      withTransactionClient: runtime.withTransactionClient,
      onBackgroundError: () => {},
    },
    basePolicy({ retry: 'sql-only-conflicts' }),
    async () => {
      attempts += 1;
      return 'retried';
    },
    fixedJitter,
  );

  assert.equal(result, 'retried');
  assert.equal(attempts, 2);
});

test('COMMIT serialization refusal does not retry without rollback confirmation', async () => {
  let attempts = 0;
  const conflict = pgDatabaseError('40001', 'ERROR', 'serialization failure');
  const rollbackError = new Error('rollback transport loss');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      throw conflict;
    }
    if (text === 'ROLLBACK') {
      throw rollbackError;
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        attempts += 1;
        return 'done';
      },
      fixedJitter,
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'serialization');
      return true;
    },
  );

  assert.equal(attempts, 1);
  assert.equal(client.discardCalls, 1);
});

test('COMMIT serialization refusal does not retry when retry policy is none', async () => {
  let attempts = 0;
  const conflict = pgDatabaseError('40001', 'ERROR', 'serialization failure');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      throw conflict;
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy({ retry: 'none' }),
      async () => {
        attempts += 1;
        return 'done';
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'serialization');
      return true;
    },
  );

  assert.equal(attempts, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 1);
});

test('COMMIT rejections without pg DatabaseError are commit-unknown', async () => {
  const cases = [
    Object.assign(new Error('looks like conflict'), { code: '40001' }),
    pgDatabaseError('40001', 'FATAL', 'fatal conflict'),
    new Error('connection dropped'),
  ];

  for (const commitError of cases) {
    let attempts = 0;
    const client = createFakeQueryClient();
    const baseQuery = client.query.bind(client);
    client.query = async (text, values) => {
      if (text === 'COMMIT') {
        throw commitError;
      }
      return baseQuery(text, values);
    };

    const runtime = directRuntime(client);

    await assert.rejects(
      executeManagedTransaction(
        {
          withTransactionClient: runtime.withTransactionClient,
          onBackgroundError: () => {},
        },
        basePolicy({ retry: 'sql-only-conflicts' }),
        async () => {
          attempts += 1;
          return 'done';
        },
        fixedJitter,
      ),
      (error: unknown) => {
        assert.ok(error instanceof DatabaseTransactionError);
        assert.equal(error.category, 'commit-unknown');
        return true;
      },
    );

    assert.equal(attempts, 1);
    assert.equal(client.discardCalls, 1);
    assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 0);
  }
});

test('unexpected COMMIT command tag is commit-unknown and discards', async () => {
  const client = createFakeQueryClient([
    async () => okResult('BEGIN'),
    async () => okResult('SELECT'),
    async () => okResult('SELECT'),
  ]);

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'done',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'commit-unknown');
      return true;
    },
  );

  assert.equal(client.discardCalls, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 0);
});

test('COMMIT transport loss is commit-unknown and discards client', async () => {
  const transportError = new Error('connection dropped');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'COMMIT') {
      throw transportError;
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'done',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'commit-unknown');
      return true;
    },
  );

  assert.equal(client.discardCalls, 1);
  assert.equal(client.queries.filter((q) => q.text === 'ROLLBACK').length, 0);
});

test('COMMIT ROLLBACK tag is not success', async () => {
  const client = createFakeQueryClient([
    async () => okResult('BEGIN'),
    async () => okResult('SELECT'),
    async () => okResult('ROLLBACK'),
  ]);

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => 'done',
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'application');
      return true;
    },
  );
});

test('timeout before COMMIT rolls back', async () => {
  const client = createFakeQueryClient();
  const runtime = directRuntime(client);
  const policy = basePolicy({
    timeoutMs: 30,
    statementTimeoutMs: 25,
    lockTimeoutMs: 10,
  });

  const runPromise = executeManagedTransaction(
    {
      withTransactionClient: runtime.withTransactionClient,
      onBackgroundError: () => {},
    },
    policy,
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
      return 'late';
    },
  );

  await assert.rejects(runPromise, (error: unknown) => {
    assert.ok(error instanceof DatabaseTransactionError);
    assert.equal(error.category, 'timeout');
    return true;
  });

  assert.equal(client.queries.at(-1)?.text, 'ROLLBACK');
});

test('rollback failure discards client and preserves callback cause', async () => {
  const callbackError = new Error('callback failed');
  const rollbackError = new Error('rollback failed');
  const client = createFakeQueryClient();
  const baseQuery = client.query.bind(client);
  client.query = async (text, values) => {
    if (text === 'ROLLBACK') {
      throw rollbackError;
    }
    return baseQuery(text, values);
  };

  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy(),
      async () => {
        throw callbackError;
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.cause, callbackError);
      return true;
    },
  );

  assert.equal(client.discardCalls, 1);
});

test('serialization conflict retries with confirmed rollback and jitter', async () => {
  let attempts = 0;
  const conflict = Object.assign(new Error('serialization failure'), {
    code: '40001',
  });

  const client = createFakeQueryClient();
  const runtime = directRuntime(client);

  const result = await executeManagedTransaction(
    {
      withTransactionClient: runtime.withTransactionClient,
      onBackgroundError: () => {},
    },
    basePolicy({ retry: 'sql-only-conflicts' }),
    async () => {
      attempts += 1;
      if (attempts < 2) {
        throw conflict;
      }
      return 'retried';
    },
    fixedJitter,
  );

  assert.equal(result, 'retried');
  assert.equal(attempts, 2);
  assert.ok(client.queries.filter((q) => q.text === 'ROLLBACK').length >= 1);
});

test('retry limit stops after max attempts', async () => {
  let attempts = 0;
  const conflict = Object.assign(new Error('serialization failure'), {
    code: '40001',
  });
  const client = createFakeQueryClient();
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy({ retry: 'sql-only-conflicts', timeoutMs: 60_000 }),
      async () => {
        attempts += 1;
        throw conflict;
      },
      fixedJitter,
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'serialization');
      return true;
    },
  );

  assert.equal(attempts, MAX_TRANSACTION_ATTEMPTS);
});

test('invalid policy name is rejected', () => {
  assert.throws(
    () => validateTransactionPolicy(basePolicy({ name: 'INVALID' })),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'invalid-config');
      return true;
    },
  );
});

test('constraint errors do not retry', async () => {
  let attempts = 0;
  const constraint = Object.assign(new Error('duplicate key'), {
    code: '23505',
  });
  const client = createFakeQueryClient();
  const runtime = directRuntime(client);

  await assert.rejects(
    executeManagedTransaction(
      {
        withTransactionClient: runtime.withTransactionClient,
        onBackgroundError: () => {},
      },
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        attempts += 1;
        throw constraint;
      },
      fixedJitter,
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'constraint');
      return true;
    },
  );

  assert.equal(attempts, 1);
});

// ---- DBF-E1-01 settlement matrix (offline) ----

type Gate<T = void> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

function createGate<T = void>(): Gate<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const SETTLE_POLICY_MS = 5_000;
const lateCommitHandlerIndex = 2;

function countText(client: FakeQueryClient, text: string): number {
  return client.queries.filter((q) => q.text === text).length;
}

function txOptions(runtime: ReturnType<typeof directRuntime>) {
  return {
    withTransactionClient: runtime.withTransactionClient,
    onBackgroundError: () => {},
  };
}

for (const [label, value] of [
  ['sentinel', { sentinel: true }],
  ['undefined', undefined],
] as const) {
  test(`own COMMIT acknowledged after admission deadline returns ${label} once without rollback or retry`, async () => {
    const clock = new FakeClock();
    const client = createFakeQueryClient();
    client.handlers[lateCommitHandlerIndex] = async () => {
      clock.tick(SETTLE_POLICY_MS + 1);
      return okResult('COMMIT');
    };
    const runtime = directRuntime(client, clock);
    let callbacks = 0;

    const result = await executeManagedTransaction(
      txOptions(runtime),
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        callbacks += 1;
        return value;
      },
    );

    assert.equal(result, value);
    assert.equal(callbacks, 1);
    assert.equal(countText(client, 'COMMIT'), 1);
    assert.equal(countText(client, 'ROLLBACK'), 0);
    assert.equal(client.releases, 1);
    assert.equal(client.discardCalls, 0);
    assert.ok(clock.nowValue > SETTLE_POLICY_MS);
  });
}

test('queued transaction keeps original deadline and still returns acknowledged late COMMIT', async () => {
  const clock = new FakeClock();
  const hold = createGate();
  const commitReached = createGate();
  const clients = [createFakeQueryClient(), createFakeQueryClient()];
  clients[1]!.handlers[lateCommitHandlerIndex] = async () => {
    commitReached.resolve();
    clock.tick(SETTLE_POLICY_MS + 1);
    return okResult('COMMIT');
  };
  let connects = 0;
  const runtime = createManagedClientRuntime<FakeQueryClient & PoolClient>({
    maxActive: 1,
    maxQueued: 1,
    acquireTimeoutMs: SETTLE_POLICY_MS,
    clock,
    connect: async () => clients[connects++] as FakeQueryClient & PoolClient,
    end: async () => {},
  });

  const holding = runtime.withClient(
    { timeoutMs: SETTLE_POLICY_MS },
    () => hold.promise,
  );
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(connects, 1);

  let callbacks = 0;
  const queued = executeManagedTransaction(
    txOptions(runtime as never),
    basePolicy(),
    async () => {
      callbacks += 1;
      return 'queued-value';
    },
  );
  await Promise.resolve();
  assert.equal(connects, 1);
  assert.ok(clock.nowValue < SETTLE_POLICY_MS);

  hold.resolve();
  await holding;
  await commitReached.promise;
  assert.equal(await queued, 'queued-value');

  assert.equal(connects, 2);
  assert.equal(callbacks, 1);
  assert.equal(countText(clients[1]!, 'COMMIT'), 1);
  assert.equal(countText(clients[1]!, 'ROLLBACK'), 0);
  assert.equal(clients[1]!.releases, 1);
  assert.equal(clients[1]!.discardCalls, 0);
  assert.equal(clients[0]!.releases, 1);
});

test('raw immediate lease still times out when callback finishes after the deadline', async () => {
  const clock = new FakeClock();
  const client = createFakeQueryClient();
  const runtime = directRuntime(client, clock);

  await assert.rejects(
    runtime.withClient({ timeoutMs: SETTLE_POLICY_MS }, async () => {
      clock.tick(SETTLE_POLICY_MS + 1);
      return 'late';
    }),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseAdmissionError);
      assert.equal(error.category, 'timeout');
      return true;
    },
  );
  assert.equal(client.releases, 1);
});

test('raw queued lease still times out when callback finishes after the original deadline', async () => {
  const clock = new FakeClock();
  const hold = createGate();
  const clients = [createFakeQueryClient(), createFakeQueryClient()];
  let connects = 0;
  const runtime = createManagedClientRuntime<FakeQueryClient & PoolClient>({
    maxActive: 1,
    maxQueued: 1,
    acquireTimeoutMs: SETTLE_POLICY_MS,
    clock,
    connect: async () => clients[connects++] as FakeQueryClient & PoolClient,
    end: async () => {},
  });

  const holding = runtime.withClient(
    { timeoutMs: SETTLE_POLICY_MS },
    () => hold.promise,
  );
  await Promise.resolve();
  await Promise.resolve();
  const queued = runtime.withClient(
    { timeoutMs: SETTLE_POLICY_MS },
    async () => {
      clock.tick(SETTLE_POLICY_MS + 1);
      return 'late';
    },
  );
  const outcome = assert.rejects(queued, (error: unknown) => {
    assert.ok(error instanceof DatabaseAdmissionError);
    assert.equal(error.category, 'timeout');
    return true;
  });
  await Promise.resolve();
  hold.resolve();
  await holding;
  await outcome;
  assert.equal(clients[1]!.releases, 1);
});

test('budget expiry inside callback prevents COMMIT, rolls back once and reports timeout', async () => {
  const clock = new FakeClock();
  const client = createFakeQueryClient();
  const runtime = directRuntime(client, clock);

  await assert.rejects(
    executeManagedTransaction(
      txOptions(runtime),
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        clock.tick(SETTLE_POLICY_MS + 1);
        return 'late';
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'timeout');
      return true;
    },
  );

  assert.equal(countText(client, 'COMMIT'), 0);
  assert.equal(countText(client, 'ROLLBACK'), 1);
  assert.equal(client.queries.at(-1)?.text, 'ROLLBACK');
  assert.equal(client.releases, 1);
  assert.equal(client.discardCalls, 0);
});

test('close while own COMMIT is unresolved waits, refuses new work, then returns value and releases once', async () => {
  const clock = new FakeClock();
  const commitReached = createGate();
  const commitGate = createGate<QueryResult>();
  const client = createFakeQueryClient();
  client.handlers[lateCommitHandlerIndex] = async () => {
    commitReached.resolve();
    return commitGate.promise;
  };
  let endCalls = 0;
  const runtime = createManagedClientRuntime<FakeQueryClient & PoolClient>({
    maxActive: 1,
    maxQueued: 0,
    acquireTimeoutMs: SETTLE_POLICY_MS,
    clock,
    connect: async () => client as FakeQueryClient & PoolClient,
    end: async () => {
      endCalls += 1;
    },
  });

  const work = executeManagedTransaction(
    txOptions(runtime as never),
    basePolicy(),
    async () => 'committed',
  );
  await commitReached.promise;

  let closed = false;
  const closing = runtime.close().then(() => {
    closed = true;
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(closed, false);
  assert.equal(endCalls, 0);
  assert.equal(client.releases, 0);

  await assert.rejects(
    runtime.withTransactionClient({ timeoutMs: 100 }, async () => 'no'),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseAdmissionError);
      assert.equal(error.category, 'closed');
      return true;
    },
  );
  assert.equal(client.releases, 0);

  clock.tick(SETTLE_POLICY_MS + 1);
  commitGate.resolve(okResult('COMMIT'));
  assert.equal(await work, 'committed');
  await closing;

  assert.equal(client.releases, 1);
  assert.equal(client.discardCalls, 0);
  assert.equal(endCalls, 1);
  assert.equal(countText(client, 'ROLLBACK'), 0);
});

test('late unknown COMMIT is commit-unknown, single attempt, no rollback, discarded', async () => {
  const clock = new FakeClock();
  const transportError = new Error('connection dropped');
  const client = createFakeQueryClient();
  client.handlers[lateCommitHandlerIndex] = async () => {
    clock.tick(SETTLE_POLICY_MS + 1);
    throw transportError;
  };
  const runtime = directRuntime(client, clock);
  let attempts = 0;

  await assert.rejects(
    executeManagedTransaction(
      txOptions(runtime),
      basePolicy({ retry: 'sql-only-conflicts' }),
      async () => {
        attempts += 1;
        return 'x';
      },
    ),
    (error: unknown) => {
      assert.ok(error instanceof DatabaseTransactionError);
      assert.equal(error.category, 'commit-unknown');
      return true;
    },
  );

  assert.equal(attempts, 1);
  assert.equal(countText(client, 'COMMIT'), 1);
  assert.equal(countText(client, 'ROLLBACK'), 0);
  assert.equal(client.releases, 1);
  assert.equal(client.discardCalls, 1);
});

const unknownBeforeCommit = new DatabaseTransactionError(
  'commit-unknown',
  'fixture',
);
const wrappedUnknown = new Error('wrapper', { cause: unknownBeforeCommit });

for (const [phase, makeError] of [
  ['callback direct', () => unknownBeforeCommit],
  ['callback cause-wrapped', () => wrappedUnknown],
  ['setup direct', () => unknownBeforeCommit],
  ['setup cause-wrapped', () => wrappedUnknown],
] as const) {
  const inSetup = phase.startsWith('setup');

  test(`${phase} commit-unknown before own COMMIT rolls back once, no COMMIT, no retry`, async () => {
    const thrown = makeError();
    const client = createFakeQueryClient();
    if (inSetup) {
      client.handlers[1] = async () => {
        throw thrown;
      };
    }
    const runtime = directRuntime(client);
    let attempts = 0;

    await assert.rejects(
      executeManagedTransaction(
        txOptions(runtime),
        basePolicy({ retry: 'sql-only-conflicts' }),
        async () => {
          attempts += 1;
          if (!inSetup) {
            throw thrown;
          }
          return 'never';
        },
      ),
      (error: unknown) => {
        assert.ok(error instanceof DatabaseTransactionError);
        assert.equal(error.category, 'commit-unknown');
        return true;
      },
    );

    assert.equal(attempts, inSetup ? 0 : 1);
    assert.equal(countText(client, 'COMMIT'), 0);
    assert.equal(countText(client, 'ROLLBACK'), 1);
    assert.equal(client.discardCalls, 0);
    assert.equal(client.releases, 1);
  });

  for (const [badLabel, badRollback] of [
    ['wrong tag', async () => okResult('COMMIT')],
    [
      'rejection',
      async () => {
        throw new Error('rollback transport loss');
      },
    ],
  ] as const) {
    test(`${phase} commit-unknown with ${badLabel} rollback discards once and preserves original`, async () => {
      const thrown = makeError();
      const client = createFakeQueryClient();
      if (inSetup) {
        client.handlers[1] = async () => {
          throw thrown;
        };
      }
      // Query 2 is the ROLLBACK in both phases (callback issues no queries).
      client.handlers[2] = badRollback;
      const runtime = directRuntime(client);

      await assert.rejects(
        executeManagedTransaction(
          txOptions(runtime),
          basePolicy({ retry: 'sql-only-conflicts' }),
          async () => {
            if (!inSetup) {
              throw thrown;
            }
            return 'never';
          },
        ),
        (error: unknown) => {
          assert.ok(error instanceof DatabaseTransactionError);
          assert.equal(error.category, 'commit-unknown');
          if (thrown === wrappedUnknown) {
            assert.equal(error.cause, wrappedUnknown);
          }
          return true;
        },
      );

      assert.equal(countText(client, 'COMMIT'), 0);
      assert.equal(countText(client, 'ROLLBACK'), 1);
      assert.equal(client.discardCalls, 1);
      assert.equal(client.releases, 1);
    });
  }
}
