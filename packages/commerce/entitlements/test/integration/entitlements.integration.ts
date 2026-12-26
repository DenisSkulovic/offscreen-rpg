import { randomUUID } from 'node:crypto';

import type { TestDatabase } from '@offscreen/db/test-database';
import { createTestDatabase } from '@offscreen/db/test-database';
import { afterAll, beforeAll, expect, test } from 'vitest';

import type { SetFeatureInput } from '../../src/index.js';
import { createEntitlementServices } from '../../src/index.js';
import { makeChange } from '../fixtures/rows.js';

const { features } = createEntitlementServices();
/** The time of a change is the database's. */
const ANY_DATE: unknown = expect.any(Date);
const NOT_HELD = { kind: 'refused', code: 'feature_not_held' };

let database: TestDatabase;
beforeAll(async () => {
  database = await createTestDatabase();
});
afterAll(async () => {
  await database.close();
});

function makeUser(): string {
  return `user-${randomUUID()}`;
}

/** A change with its own identity, for an account of its own unless the case names one. */
function makeNewChange(changes: Partial<SetFeatureInput> = {}) {
  return makeChange({
    changeId: randomUUID(),
    userId: makeUser(),
    ...changes,
  });
}

async function setFeature(change: SetFeatureInput) {
  return await database.db.transaction(
    async (tx) => await features.setFeature(tx, change),
  );
}

async function checkFeature(userId: string) {
  return await features.checkFeature(database.db, {
    userId,
    feature: 'live_writing',
  });
}

async function listRecords(userId: string) {
  const { rows } = await database.admin.query<Record<string, unknown>>(
    `
      SELECT
        change.id,
        change.feature,
        change.version,
        change.previous_held,
        change.held,
        change.operator_id,
        change.reason
      FROM
        entitlement_change AS change
      WHERE
        change.user_id = $1
      ORDER BY
        change.version
    `,
    [userId],
  );
  return rows;
}

/** Makes one change, and a second one that waits until the first is committed. */
async function overlap(first: SetFeatureInput, second: SetFeatureInput) {
  const { made, waiting } = await database.db.transaction(async (tx) => {
    const made = await features.setFeature(tx, first);
    const waiting = setFeature(second);
    await database.waitUntilBlocked();
    return { made, waiting };
  });
  return [made, await waiting];
}

test('ENT-2 ENT-23 ENT-34 a check answers from the last change, or from the default when there is none', async () => {
  const userId = makeUser();

  const unchanged = await checkFeature(userId);
  await setFeature(makeNewChange({ userId, held: false }));
  const revoked = await checkFeature(userId);
  await setFeature(makeNewChange({ userId, held: true, expectedVersion: 1 }));
  const granted = await checkFeature(userId);

  expect([unchanged, revoked, granted]).toStrictEqual([
    undefined,
    NOT_HELD,
    undefined,
  ]);
});

test('ENT-6 ENT-12 ENT-33 each change gets the next version and its own record', async () => {
  const first = makeNewChange();
  const second = makeNewChange({
    userId: first.userId,
    held: false,
    expectedVersion: 1,
  });

  const third = makeNewChange({
    userId: first.userId,
    held: true,
    expectedVersion: 2,
  });

  const results = [
    await setFeature(first),
    await setFeature(second),
    await setFeature(third),
  ];

  expect(results).toStrictEqual([
    { kind: 'updated', version: 1 },
    { kind: 'updated', version: 2 },
    { kind: 'updated', version: 3 },
  ]);
  expect(await listRecords(first.userId)).toStrictEqual([
    {
      id: first.changeId,
      feature: 'live_writing',
      version: 1,
      previous_held: true,
      held: true,
      operator_id: 'operator-1',
      reason: 'closed access',
    },
    {
      id: second.changeId,
      feature: 'live_writing',
      version: 2,
      previous_held: true,
      held: false,
      operator_id: 'operator-1',
      reason: 'closed access',
    },
    {
      id: third.changeId,
      feature: 'live_writing',
      version: 3,
      previous_held: false,
      held: true,
      operator_id: 'operator-1',
      reason: 'closed access',
    },
  ]);
});

test.each([{ expectedVersion: null }, { expectedVersion: 7 }])(
  'ENT-25 a change that names version $expectedVersion instead of 1 changes nothing',
  async ({ expectedVersion }) => {
    const first = makeNewChange();
    await setFeature(first);

    const result = await setFeature(
      makeNewChange({ userId: first.userId, held: false, expectedVersion }),
    );

    expect(result).toStrictEqual({ kind: 'refused', code: 'version_mismatch' });
    expect(await checkFeature(first.userId)).toBeUndefined();
    expect(await listRecords(first.userId)).toHaveLength(1);
  },
);

test('ENT-7 ENT-28 a repeat that arrives while the first call is in progress gets its version', async () => {
  const change = makeNewChange();

  const results = await overlap(change, change);

  expect(results).toStrictEqual([
    { kind: 'updated', version: 1 },
    { kind: 'existing', version: 1 },
  ]);
});

test('ENT-27 a change identity another account is using is a conflict and changes nothing', async () => {
  const first = makeNewChange();
  const second = makeNewChange({ changeId: first.changeId, held: false });

  const results = await overlap(first, second);

  expect(results).toStrictEqual([
    { kind: 'updated', version: 1 },
    { kind: 'conflict' },
  ]);
  expect(await checkFeature(second.userId)).toBeUndefined();
});

test('ENT-9 a change touches only its own account', async () => {
  const other = makeNewChange();
  await setFeature(other);
  const first = makeNewChange();
  await setFeature(first);

  await setFeature(
    makeNewChange({ userId: first.userId, held: false, expectedVersion: 1 }),
  );

  expect(await checkFeature(other.userId)).toBeUndefined();
  expect(await checkFeature(first.userId)).toStrictEqual(NOT_HELD);
});

test('ENT-10 a read shows each feature with its source, version and last change', async () => {
  const { userId } = makeNewChange();
  await setFeature(makeNewChange({ userId }));
  await setFeature(
    makeNewChange({
      userId,
      held: false,
      expectedVersion: 1,
      operator: 'operator-2',
      reason: 'access ended',
    }),
  );

  const read = await features.readFeatures(database.db, { userId });

  expect(read).toStrictEqual({
    kind: 'features',
    features: [
      {
        feature: 'live_writing',
        kind: 'boolean',
        held: false,
        source: 'operator',
        version: 2,
        lastChange: {
          operator: 'operator-2',
          reason: 'access ended',
          at: ANY_DATE,
        },
      },
    ],
  });
});

test('ENT-16 of two first changes at once only one is recorded', async () => {
  const { userId } = makeNewChange();

  const results = await overlap(
    makeNewChange({ userId, held: false }),
    makeNewChange({ userId, held: true }),
  );

  expect(results).toStrictEqual([
    { kind: 'updated', version: 1 },
    { kind: 'refused', code: 'version_mismatch' },
  ]);
  expect(await listRecords(userId)).toHaveLength(1);
  // The refused call would have granted the feature.
  expect(await checkFeature(userId)).toStrictEqual(NOT_HELD);
});

test('ENT-16 of two later changes at once that name the same version only one is recorded', async () => {
  const { userId } = makeNewChange();
  await setFeature(makeNewChange({ userId }));

  const results = await overlap(
    makeNewChange({ userId, held: false, expectedVersion: 1 }),
    makeNewChange({ userId, held: true, expectedVersion: 1 }),
  );

  expect(results).toStrictEqual([
    { kind: 'updated', version: 2 },
    { kind: 'refused', code: 'version_mismatch' },
  ]);
  expect(await checkFeature(userId)).toStrictEqual(NOT_HELD);
  expect(await listRecords(userId)).toHaveLength(2);
});
