// The local operator's Usage actions against the real Usage ledger in a disposable PostgreSQL
// (DB_TEST_ADMIN_URL), with `@offscreen/usage` built. Each case has a database of its own.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTestFinished, test } from 'vitest';
import { createAdministrationServices } from '../../packages/commerce/usage/dist/src/public/administration.index.js';
import { createTestDatabase } from '../../packages/foundation/db/dist/src/test-database/index.js';
import { provisionLive, provisionScripted } from './usage-operator.ts';

const USD = 1_000_000n;

const PLATFORM = [
  'scripted:platform:day=1000000000',
  'scripted:platform:lifetime=1000000000',
];

const usage = createAdministrationServices();

/** A ledger where scripted play is provisioned and one user has an account without a live limit. */
async function provisioned() {
  const database = await createTestDatabase();
  onTestFinished(() => database.close());
  const db = database.owner;
  const scriptedSet = await provisionScripted(usage, db);
  const userId = randomUUID();
  const account = await provisionLive(usage, db, userId);
  const limits = async () => {
    const { rows } = await database.admin.query<{ line: string }>(
      `select mode || ':' || case when account_id is null then 'platform' else 'account' end
              || ':' || "window" || '=' || amount_microusd as line
         from usage_limit where retired_at is null order by line`,
    );
    return rows.map(({ line }) => line);
  };
  return { db, userId, account, scriptedSet, limits };
}

const ACTOR = { operatorId: 'test', reason: 'test' };

test('DEV-18 DEV-21 provisioning sets the scripted platform limits and gives an account its scripted allowance alone', async () => {
  const { account, scriptedSet, limits } = await provisioned();
  assert.equal(scriptedSet, 2);
  assert.equal(account.created, true);
  assert.equal(account.limitsSet, 1);
  assert.deepEqual(await limits(), [
    'scripted:account:lifetime=20000000',
    ...PLATFORM,
  ]);
});

test('DEV-18 provisioning live again replaces the amount of the live allowance', async () => {
  const { db, userId, limits } = await provisioned();
  await provisionLive(usage, db, userId, USD);
  const again = await provisionLive(usage, db, userId, 2n * USD);
  assert.equal(again.created, false);
  assert.equal(again.limitsSet, 1);
  assert.deepEqual(await limits(), [
    'live:account:lifetime=2000000',
    'scripted:account:lifetime=20000000',
    ...PLATFORM,
  ]);
});

test('DEV-18 provisioning live sets the allowance again after it was retired', async () => {
  const { db, userId, account, limits } = await provisioned();
  await provisionLive(usage, db, userId, USD);
  const retired = await usage.finance.financeTransaction(
    db,
    'nobody',
    (tx, fin) =>
      usage.limits.retireLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'live',
        accountId: account.accountId,
        window: 'lifetime',
        expectedVersion: 1,
        ...ACTOR,
      }),
  );
  assert.equal(retired.kind, 'committed');
  await provisionLive(usage, db, userId, 2n * USD);
  assert.ok((await limits()).includes('live:account:lifetime=2000000'));
});

test('DEV-21 a scripted limit someone changed survives provisioning again', async () => {
  const { db, userId, account, limits } = await provisioned();
  const changed = await usage.finance.financeTransaction(
    db,
    'nobody',
    (tx, fin) =>
      usage.limits.setLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'scripted',
        accountId: account.accountId,
        window: 'lifetime',
        scope: { source: null, provider: null, item: null },
        amountMicrousd: 5n * USD,
        expectedVersion: 1,
        ...ACTOR,
      }),
  );
  assert.equal(changed.kind, 'committed');
  assert.equal(await provisionScripted(usage, db), 0);
  await provisionLive(usage, db, userId);
  assert.deepEqual(await limits(), [
    'scripted:account:lifetime=5000000',
    ...PLATFORM,
  ]);
});
