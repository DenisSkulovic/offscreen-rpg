// The local operator's Usage actions against the real Usage ledger in a disposable PostgreSQL
// (DB_TEST_ADMIN_URL), with `@offscreen/usage` built.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { provisionLive, provisionScripted } from './usage-operator.mjs';

const USD = 1_000_000n;
const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
const USAGE = join(REPO, 'packages/commerce/usage');

test('DEV-18 provisioning against the real Usage ledger', async () => {
  const fixture = join(USAGE, 'build/test/fixtures/database.js');
  const administration = join(USAGE, 'dist/src/public/administration.index.js');
  execFileSync('pnpm', ['exec', 'tsc', '-p', 'tsconfig.test.json'], {
    cwd: USAGE,
  });
  const { createTestDatabase } = await import(pathToFileURL(fixture).href);
  const { createAdministrationServices } = await import(
    pathToFileURL(administration).href
  );
  const usage = createAdministrationServices();
  const database = await createTestDatabase();
  try {
    const db = database.owner;
    const userId = randomUUID();
    const limits = async () =>
      (
        await database.admin.query(
          `select mode, account_id is null as platform, "window", amount_microusd::text as amount
             from usage_limit order by mode, platform, "window"`,
        )
      ).rows.map(
        (r) =>
          `${r.mode}:${r.platform ? 'platform' : 'account'}:${r.window}=${r.amount}`,
      );

    assert.equal(await provisionScripted(usage, db), 2);
    const live = await provisionLive(usage, db, userId);
    assert.equal(live.created, true);
    assert.equal(live.limitsSet, 1);
    assert.equal((await provisionLive(usage, db, userId, USD)).limitsSet, 1);
    assert.equal(
      (await provisionLive(usage, db, userId, 2n * USD)).limitsSet,
      1,
    );
    const [account] = (
      await database.admin.query(
        'select id::text as id from usage_account where user_id = $1',
        [userId],
      )
    ).rows;
    await usage.finance.financeTransaction(db, (tx, fin) =>
      usage.limits.retireLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'live',
        accountId: account.id,
        window: 'lifetime',
        expectedVersion: 2,
        operatorId: 'test',
        reason: 'test',
      }),
    );
    assert.equal(
      (await provisionLive(usage, db, userId, 2n * USD)).limitsSet,
      1,
    );
    assert.equal(await provisionScripted(usage, db), 0);
    // A scripted limit someone changed survives provisioning the account live again.
    await usage.finance.financeTransaction(db, (tx, fin) =>
      usage.limits.setLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'scripted',
        accountId: account.id,
        window: 'lifetime',
        scope: { source: null, provider: null, item: null },
        amountMicrousd: 5n * USD,
        expectedVersion: 1,
        operatorId: 'test',
        reason: 'test',
      }),
    );
    assert.equal(
      (await provisionLive(usage, db, userId, 2n * USD)).created,
      false,
    );
    assert.deepEqual(await limits(), [
      'live:account:lifetime=2000000',
      'scripted:account:lifetime=5000000',
      'scripted:platform:day=1000000000',
      'scripted:platform:lifetime=1000000000',
    ]);
  } finally {
    await database.close();
  }
});
