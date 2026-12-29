import { setTimeout as pause } from 'node:timers/promises';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Client } from 'pg';
import { readDatabaseConfig } from '../connection/database-config.rules.js';
import type { Database, Db } from '../connection/database.client.js';
import { createDatabase } from '../connection/database.module.js';
import { isTransactionControl, toQueryPlan } from './query-plan.rules.js';
import type { QueryPlan } from './query-plan.rules.js';
import type { TestServerClient } from './test-server.client.js';
import type { LoginUrls, TestLogin } from './test-server.rules.js';

/** What a test receives: the database is already open. */
export type TestDatabase = Omit<TestDatabaseClient, 'open'>;

const POOL_MAX = '8';
const BLOCKED_WITHIN_MS = 5000;
const LOOK_EVERY_MS = 10;

/** The connections to one test database, from its creation to its drop. */
export class TestDatabaseClient {
  /** The runtime login's client, as the application uses it. */
  readonly db: Db;
  /** The migrator's client: the login that owns the tables and provisions. */
  readonly owner: Db;
  /** A superuser session, for setup no service offers and for inspection. */
  readonly admin: Client;
  private readonly pools: Database[] = [];
  private readonly clients: Client[] = [];
  private closing: Promise<void> | undefined;
  private readonly server: Pick<
    TestServerClient,
    | 'connect'
    | 'createCopy'
    | 'applyHistory'
    | 'countBlocked'
    | 'dropCopy'
    | 'close'
  >;

  constructor(
    private readonly name: string,
    readonly urls: LoginUrls,
    server: TestDatabaseClient['server'],
  ) {
    this.server = server;
    this.db = this.openDatabase('runtime').db;
    this.owner = this.openDatabase('owner').db;
    this.admin = this.addClient('admin');
  }

  /** Creates the database this object stands for, or leaves nothing behind. */
  async open(upTo?: string): Promise<void> {
    try {
      await this.server.connect();
      await this.server.createCopy(this.name, upTo);
      await this.admin.connect();
    } catch (error) {
      // The first failure is the one to report.
      await Promise.allSettled([this.close()]);
      throw error;
    }
  }

  /** Applies the rest of the history, or the part through `upTo`, as a deployment does. */
  async migrate(upTo?: string): Promise<void> {
    await this.server.applyHistory(this.name, upTo);
  }

  /** A further session of its own, for a race; `close` ends it. */
  async openClient(login: TestLogin): Promise<Client> {
    const client = this.addClient(login);
    await client.connect();
    return client;
  }

  /** A further pool of its own, as another process has; `close` ends it. */
  openDatabase(login: TestLogin): Database {
    const pool = createDatabase(
      readDatabaseConfig({
        DATABASE_URL: this.urls[login],
        DB_POOL_MAX: POOL_MAX,
      }),
      () => undefined,
    );
    this.pools.push(pool);
    return pool;
  }

  /** Resolves once `sessions` sessions of this database wait for a lock. */
  async waitUntilBlocked(sessions = 1): Promise<void> {
    const deadline = Date.now() + BLOCKED_WITHIN_MS;
    while ((await this.server.countBlocked(this.name)) < sessions) {
      if (Date.now() > deadline) {
        const wanted = sessions === 1 ? 'no session' : 'too few sessions';
        throw new Error(
          `${wanted} waited for a lock within ${String(BLOCKED_WITHIN_MS)} ms`,
        );
      }
      await pause(LOOK_EVERY_MS);
    }
  }

  /**
   * Runs `run` with a runtime client like `db` and returns, with its result, PostgreSQL's plan of
   * each statement it sent: what the code really sends, never a copy of it.
   */
  async planQueries<R>(
    run: (db: Db) => Promise<R>,
  ): Promise<{ readonly result: R; readonly plans: readonly QueryPlan[] }> {
    const pool = this.openDatabase('runtime').db.$client;
    const sent: {
      readonly statement: string;
      readonly values: readonly unknown[];
    }[] = [];
    const logQuery = (statement: string, values: unknown[]) => {
      sent.push({ statement, values });
    };
    const result = await run(drizzle(pool, { logger: { logQuery } }));

    const plans: QueryPlan[] = [];
    const client = await pool.connect();
    try {
      for (const { statement, values } of sent) {
        if (isTransactionControl(statement)) {
          continue;
        }
        // ANALYZE runs the statement, so what it changes is rolled back.
        await client.query('BEGIN');
        const explained = await client.query(
          `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${statement}`,
          [...values],
        );
        await client.query('ROLLBACK');
        plans.push(toQueryPlan(statement, explained.rows[0]));
      }
    } finally {
      client.release(true);
    }
    return { result, plans };
  }

  /** Ends every connection opened here and drops the database. */
  close = (): Promise<void> => {
    this.closing ??= this.release();
    return this.closing;
  };

  private addClient(login: TestLogin): Client {
    const client = new Client({ connectionString: this.urls[login] });
    // A session the test itself ends rejects its next query; unhandled, the event would end the process.
    client.on('error', () => undefined);
    this.clients.push(client);
    return client;
  }

  private async release(): Promise<void> {
    const ending = [
      ...this.pools.map((pool) => pool.close()),
      ...this.clients.map((client) => client.end()),
    ];
    try {
      await Promise.allSettled(ending);
      await this.server.dropCopy(this.name);
    } finally {
      await this.server.close();
    }
    // Only now is the first one that failed to end reported.
    await Promise.all(ending);
  }
}
