// The real Usage keeps the contract its fake is held to (USG-72).
// Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, afterEach, before } from 'node:test';
import { setFreeze } from '../../src/freeze.js';
import { usageOf } from '../../src/composition/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run } from '../fixtures/usage.js';
import { usageContract } from '../fixtures/usage-contract.js';

let t: TestDatabase;
const versions = new Map<string, number>();
before(async () => {
  t = await createTestDatabase();
});
after(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

usageContract(() => ({
  db: t.db,
  usage: usageOf({}),
  payer: () => fundedAccount(t),
  setFrozen: async (accountId, frozen) => {
    const set = await run(t.owner, (tx, fin) =>
      setFreeze(tx, fin, {
        changeId: randomUUID(),
        accountId,
        frozen,
        expectedVersion: versions.get(accountId) ?? null,
        operatorId: 'operator',
        reason: 'test',
      }),
    );
    if (set.status !== 'set') {
      assert.fail(`the freeze was not set: ${set.status}`);
    }
    versions.set(accountId, set.version);
  },
}));
