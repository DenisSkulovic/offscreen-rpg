// The part of `pnpm dev:load:money` (DEV-75) that makes the changes. `money.sh` starts the server.
// Usage is the built package, as the applications run it.
import { randomUUID } from 'node:crypto';
import { cpus } from 'node:os';
import process from 'node:process';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import type { Database, Db } from '@offscreen/db';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { createAdministrationServices } from '../../../packages/commerce/usage/dist/src/public/administration.index.js';
import type { FinanceResult } from '../../../packages/commerce/usage/dist/src/public/composition.index.js';
import { startDelayProxy } from './delay-proxy.ts';
import { refuseOtherServers } from './guard.ts';
import { countBusy, percentile, toReport } from './money-report.ts';
import type { Round } from './money-report.ts';
import { expectKind, takeStep, usage } from './money-step.ts';
import type { Change, Payer } from './money-step.ts';

const ACCOUNTS = 24;
const POOLS = 3;
const POOL_MAX = 8;
const ROUND_MS = 10_000;
/** The start of a round, which is not counted: connections and first queries take longer. */
const WARM_UP_MS = 3000;
const DELAY_MS = 1;
const ROUND_TRIPS = 50;
const AMPLE = 1_000_000_000_000n;

const administration = createAdministrationServices();

/** What one round counts while it runs. */
interface Tally {
  changes: number;
  steps: number;
  readonly timesMs: number[];
  readonly refusals: Record<string, number>;
}

/** A change of money that is tried until Usage is not busy. */
function toChange(db: Db, tally: Tally): Change {
  return async (payer, body) => {
    for (;;) {
      const start = performance.now();
      const result = await usage.finance.financeTransaction(db, payer, body);
      tally.timesMs.push(performance.now() - start);
      if (result.kind === 'committed') {
        tally.changes += 1;
        return result.value;
      }
      countBusy(tally.refusals, result);
    }
  };
}

async function committed<T>(result: Promise<FinanceResult<T>>): Promise<T> {
  return expectKind(await result, 'committed').value;
}

/** An account with an allowance that no run uses up. */
async function fundAccount({ db, owner }: TestDatabase): Promise<Payer> {
  const userId = randomUUID();
  const { accountId } = expectKind(
    await committed(
      administration.finance.financeTransaction(db, 'nobody', (tx, fin) =>
        administration.accounts.createAccount(tx, fin, userId),
      ),
    ),
    'account',
  );
  await setLimit(owner, accountId, 'lifetime');
  return { userId, accountId };
}

async function setLimit(
  owner: Db,
  accountId: string | null,
  window: 'lifetime' | 'day',
): Promise<void> {
  const result = await committed(
    administration.finance.financeTransaction(owner, 'nobody', (tx, fin) =>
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
  payers: readonly Payer[],
  tally: Tally,
  durationMs: number,
): Promise<number> {
  const start = performance.now();
  await Promise.all(
    payers.map(async (payer, at) => {
      const pool = pools[at % POOLS];
      while (pool !== undefined && performance.now() - start < durationMs) {
        await takeStep(toChange(pool.db, tally), payer);
        tally.steps += 1;
      }
    }),
  );
  return performance.now() - start;
}

async function runRound(
  name: string,
  url: string,
  payers: readonly Payer[],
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
    await takeSteps(pools, payers, toTally(), WARM_UP_MS);
    const tally = toTally();
    const tookMs = await takeSteps(pools, payers, tally, ROUND_MS);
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
    const payers: Payer[] = [];
    for (let made = 0; made < ACCOUNTS; made += 1) {
      payers.push(await fundAccount(database));
    }
    const url = new URL(database.urls.runtime);
    const rounds = [await runRound('beside', url.href, payers)];
    const proxy = await startDelayProxy(Number(url.port), DELAY_MS);
    url.port = String(proxy.port);
    try {
      rounds.push(await runRound('1 ms delay', url.href, payers));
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
