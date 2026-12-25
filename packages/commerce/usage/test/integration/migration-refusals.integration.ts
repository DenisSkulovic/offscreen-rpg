// What the metering migration (0028) refuses to convert (USG-66): each refusal leaves the database as
// it was. Needs DB_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createTestDatabase } from '@offscreen/db/test-database';
import { seedAccount, seedOperation } from '../fixtures/pre-metering.js';
import type { OldAttempt } from '../fixtures/pre-metering.js';
import { rows } from '../fixtures/provisional.js';

const BEFORE = '0027_text_store_cutover';

/** The PostgreSQL message of a failed migration: the deepest error in its cause chain. */
function databaseMessage(error: unknown): string {
  let message = String(error);
  for (let layer = error, depth = 0; depth < 6; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      break;
    }
    if (Reflect.get(layer, 'severity') !== undefined) {
      message = String(Reflect.get(layer, 'message'));
    }
    layer = Reflect.get(layer, 'cause');
  }
  return message;
}

function settled(provider: string, cost: bigint, effectId: string): OldAttempt {
  return { provider, state: 'settled', amount: 300n, cost, effectId };
}

async function refuses(
  seed: (
    db: Awaited<ReturnType<typeof createTestDatabase>>['admin'],
  ) => Promise<void>,
  expected: RegExp,
): Promise<void> {
  const old = await createTestDatabase({ upTo: BEFORE });
  try {
    await seed(old.admin);
    await assert.rejects(old.migrate(), (error: unknown) => {
      assert.match(databaseMessage(error), expected);
      return true;
    });
    // One transaction: nothing of the migration remains.
    const [found] = await rows<{ metered: boolean; total: boolean }>(
      old.admin,
      `
        SELECT
          to_regclass('usage_meter') IS NOT NULL AS metered,
          to_regclass('usage_total') IS NOT NULL AS total
      `,
    );
    assert.deepEqual(found, { metered: false, total: true });
  } finally {
    await old.close();
  }
}

test('USG-66 the migration refuses while an operation is open', async () => {
  await refuses(async (db) => {
    const accountId = await seedAccount(db);
    await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 100n,
      closed: false,
    });
  }, /operation\(s\) are still open/);
});

test('USG-66 the migration refuses an operation with attempts on more than one route', async () => {
  await refuses(async (db) => {
    const accountId = await seedAccount(db);
    await seedOperation(db, {
      accountId,
      mode: 'scripted',
      cap: 1000n,
      closed: true,
      attempts: [
        { provider: 'e2e-provider', state: 'released', amount: 100n },
        {
          provider: 'e2e-provider',
          item: 'model-b',
          state: 'released',
          amount: 100n,
        },
      ],
    });
  }, /more than one route/);
});

test('USG-66 the migration lists the unmapped attempt ids in its error', async () => {
  const old = await createTestDatabase({ upTo: BEFORE });
  try {
    const accountId = await seedAccount(old.admin);
    const odd = await seedOperation(old.admin, {
      accountId,
      mode: 'live',
      cap: 1000n,
      closed: true,
      attempts: [settled('deepinfra', 100n, 'gen-9')],
    });
    await assert.rejects(old.migrate(), (error: unknown) => {
      assert.ok(databaseMessage(error).includes(odd.attemptIds.join(', ')));
      return true;
    });
  } finally {
    await old.close();
  }
});
