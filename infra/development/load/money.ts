// The part of `pnpm dev:load:money` (DEV-75) that makes the changes. `money.sh` starts the server.
// Usage is the built package, as the applications run it.
import { randomUUID } from 'node:crypto';
import { cpus } from 'node:os';
import process from 'node:process';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import type { Database, Db, Tx } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createAdministrationServices } from '../../../packages/commerce/usage/dist/src/public/administration.index.js';
import { createUsageServices } from '../../../packages/commerce/usage/dist/src/public/composition.index.js';
import type {
  FinanceLock,
  FinanceResult,
} from '../../../packages/commerce/usage/dist/src/public/composition.index.js';
import { startDelayProxy } from './delay-proxy.ts';
import { refuseOtherServers } from './guard.ts';
import { countBusy, percentile, toReport } from './money-report.ts';
import type { Round } from './money-report.ts';

const ACCOUNTS = 24;
const POOLS = 3;
const POOL_MAX = 8;
/** Model calls of one step: with opening, binding and closing, 15 changes of money. */
const CALLS = 4;
const ROUND_MS = 10_000;
/** The start of a round, which is not counted: connections and first queries take longer. */
const WARM_UP_MS = 3000;
const DELAY_MS = 1;
const ROUND_TRIPS = 50;
const AMPLE = 1_000_000_000_000n;
const HOUR_MS = 3_600_000;

const usage = createUsageServices();
const administration = createAdministrationServices();

/** What one round counts while it runs. */
interface Tally {
  changes: number;
  steps: number;
  readonly timesMs: number[];
  readonly refusals: Record<string, number>;
}

/** One change of money in its own transaction. */
type Change = <T>(body: (tx: Tx, fin: FinanceLock) => Promise<T>) => Promise<T>;

/** A change of money that is tried until Usage is not busy. */
function toChange(db: Db, tally: Tally): Change {
  return async (body) => {
    for (;;) {
      const start = performance.now();
      const result = await usage.finance.financeTransaction(db, body);
      tally.timesMs.push(performance.now() - start);
      if (result.kind === 'committed') {
        tally.changes += 1;
        return result.value;
      }
      countBusy(tally.refusals, result);
    }
  };
}

/** The answer of a kind that the step needs; any other ends the measurement. */
function expectKind<R extends { readonly kind: string }, K extends R['kind']>(
  result: R,
  kind: K,
): Extract<R, { readonly kind: K }> {
  if (!isKind(result, kind)) {
    const named = 'code' in result ? String(result.code) : result.kind;
    throw new Error(
      `dev: the measurement ends: expected ${kind}, got ${named}`,
    );
  }
  return result;
}

function isKind<R extends { readonly kind: string }, K extends R['kind']>(
  result: R,
  kind: K,
): result is Extract<R, { readonly kind: K }> {
  return result.kind === kind;
}

async function committed<T>(result: Promise<FinanceResult<T>>): Promise<T> {
  return expectKind(await result, 'committed').value;
}

/** An account with an allowance that no run uses up. */
async function fundAccount({ db, owner }: TestDatabase): Promise<string> {
  const { accountId } = expectKind(
    await committed(
      administration.finance.financeTransaction(db, (tx, fin) =>
        administration.accounts.createAccount(tx, fin, randomUUID()),
      ),
    ),
    'account',
  );
  await setLimit(owner, accountId, 'lifetime');
  return accountId;
}

async function setLimit(
  owner: Db,
  accountId: string | null,
  window: 'lifetime' | 'day',
): Promise<void> {
  const result = await committed(
    administration.finance.financeTransaction(owner, (tx, fin) =>
      administration.limits.setLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'scripted',
        accountId,
        window,
        amountMicrousd: AMPLE,
        expectedVersion: null,
        operatorId: 'operator',
        reason: 'measurement',
      }),
    ),
  );
  expectKind(result, 'set');
}

/** One step of a story: open, bind, four calls, close. */
async function takeStep(change: Change, accountId: string): Promise<void> {
  const execution = 'execution';
  const route = { source: 'llm', provider: 'openrouter', item: 'model' };
  const { operationId } = expectKind(
    await change((tx, fin) =>
      usage.operations.openOperation(tx, fin, {
        taskKey: randomUUID(),
        mode: 'scripted',
        accountId,
        allocations: [{ ...route, maxMicrousd: 1000n }],
        maxAttempts: CALLS,
        deadline: new Date(Date.now() + HOUR_MS),
        actorId: 'actor',
        purpose: 'measurement',
        subjectId: null,
      }),
    ),
    'opened',
  );
  expectKind(
    await change((tx, fin) =>
      usage.operations.bindExecution(tx, fin, { operationId, execution }),
    ),
    'bound',
  );
  for (let call = 0; call < CALLS; call += 1) {
    await makeCall(change, {
      ...route,
      operationId,
      execution,
      attemptKey: `call-${String(call)}`,
      amountMicrousd: 100n,
    });
  }
  expectKind(
    await change((tx, fin) =>
      usage.operations.closeOperation(tx, fin, {
        operationId,
        execution,
        outcome: 'delivered',
      }),
    ),
    'closed',
  );
}

/** One model call: reserve, authorize, settle. */
async function makeCall(
  change: Change,
  input: Parameters<typeof usage.attempts.reserveAttempt>[2],
): Promise<void> {
  const { attemptId } = expectKind(
    await change((tx, fin) => usage.attempts.reserveAttempt(tx, fin, input)),
    'reserved',
  );
  expectKind(
    await change((tx, fin) =>
      usage.attempts.authorizeAttempt(tx, fin, {
        attemptId,
        execution: input.execution,
      }),
    ),
    'authorized',
  );
  expectKind(
    await change((tx, fin) =>
      usage.settlement.settleAttempt(tx, fin, {
        attemptId,
        outcome: { costUsd: '0.00005', effectId: randomUUID() },
      }),
    ),
    'settled',
  );
}

/** The median time of the shortest statement. */
async function timeRoundTrip({ db }: Database): Promise<number> {
  const times: number[] = [];
  for (let run = 0; run < ROUND_TRIPS; run += 1) {
    const start = performance.now();
    await db.$client.query('SELECT 1');
    times.push(performance.now() - start);
  }
  return percentile(times, 0.5);
}

const toTally = (): Tally => ({
  changes: 0,
  steps: 0,
  timesMs: [],
  refusals: {},
});

/** Every account takes steps, one after another, for `durationMs`; returns how long it took. */
async function takeSteps(
  pools: readonly Database[],
  accounts: readonly string[],
  tally: Tally,
  durationMs: number,
): Promise<number> {
  const start = performance.now();
  await Promise.all(
    accounts.map(async (accountId, at) => {
      const pool = pools[at % POOLS];
      while (pool !== undefined && performance.now() - start < durationMs) {
        await takeStep(toChange(pool.db, tally), accountId);
        tally.steps += 1;
      }
    }),
  );
  return performance.now() - start;
}

async function runRound(
  name: string,
  url: string,
  accounts: readonly string[],
): Promise<Round> {
  const pools = Array.from({ length: POOLS }, () =>
    createDatabase(
      readDatabaseConfig({
        DATABASE_URL: url,
        DB_POOL_MAX: String(POOL_MAX),
      }),
      () => undefined,
    ),
  );
  try {
    const [first] = pools;
    const roundTripMs = first === undefined ? 0 : await timeRoundTrip(first);
    await takeSteps(pools, accounts, toTally(), WARM_UP_MS);
    const tally = toTally();
    const tookMs = await takeSteps(pools, accounts, tally, ROUND_MS);
    return { ...tally, name, seconds: tookMs / 1000, roundTripMs };
  } finally {
    await Promise.all(pools.map((pool) => pool.close()));
  }
}

async function measure(): Promise<void> {
  await refuseOtherServers();
  const database = await createTestDatabase();
  try {
    await setLimit(database.owner, null, 'lifetime');
    await setLimit(database.owner, null, 'day');
    const accounts: string[] = [];
    for (let made = 0; made < ACCOUNTS; made += 1) {
      accounts.push(await fundAccount(database));
    }
    const url = new URL(database.urls.runtime);
    const rounds = [await runRound('beside', url.href, accounts)];
    const proxy = await startDelayProxy(Number(url.port), DELAY_MS);
    url.port = String(proxy.port);
    try {
      rounds.push(await runRound('1 ms delay', url.href, accounts));
    } finally {
      await proxy.close();
    }
    console.log(
      toReport(rounds, {
        loadBefore: Number(process.env.LOAD_BEFORE),
        // Not `availableParallelism`, which answers for the memory box, while the load is the machine's.
        processors: cpus().length,
      }),
    );
  } finally {
    await database.close();
  }
}

await measure();
