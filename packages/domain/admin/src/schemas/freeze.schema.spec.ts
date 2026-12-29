import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  freezeReceiptSchema,
  freezeStateSchema,
  accountFreezeSchema,
  platformFreezeSchema,
  setFreezeSchema,
  setPlatformFreezeSchema,
  usageAccountsQuerySchema,
  usageAccountsSchema,
} from './freeze.schema.js';

const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const AT = '2026-12-08T10:00:00.000Z';

const accepts = (
  schema: { safeParse(value: unknown): { success: boolean } },
  value: unknown,
) => schema.safeParse(value).success;

const change = { frozen: true, expectedVersion: null, reason: 'why' };

test('AD-46 a freeze command says what to set, against which version and why, and nothing else', () => {
  assert.ok(accepts(setPlatformFreezeSchema, change));
  assert.ok(
    accepts(setPlatformFreezeSchema, { ...change, expectedVersion: '1' }),
  );
  for (const wrong of [
    { frozen: 'yes' },
    { expectedVersion: '0' },
    { reason: ' ' },
    { accountId: ID },
    { limitMicrousd: '1' },
  ]) {
    assert.ok(
      !accepts(setPlatformFreezeSchema, { ...change, ...wrong }),
      JSON.stringify(wrong),
    );
  }
  assert.ok(accepts(setFreezeSchema, { ...change, accountId: ID }));
  assert.ok(!accepts(setFreezeSchema, change));
  assert.ok(!accepts(setFreezeSchema, { ...change, accountId: null }));
  assert.ok(!accepts(setFreezeSchema, { ...change, accountId: ID, extra: 1 }));
});

const state = {
  frozen: false,
  version: '1',
  operatorId: 'staff',
  reason: 'r'.repeat(1024),
  changedAt: AT,
};

test('AD-11 AD-14 AD-43 a freeze is shown with who, why and when, and a receipt with its version', () => {
  assert.ok(accepts(freezeStateSchema, state));
  assert.ok(
    !accepts(freezeStateSchema, { ...state, reason: 'r'.repeat(1025) }),
  );
  assert.ok(!accepts(freezeStateSchema, { ...state, email: 'a@b.test' }));
  assert.ok(accepts(platformFreezeSchema, { freeze: null, observedAt: AT }));
  assert.ok(
    !accepts(platformFreezeSchema, {
      freeze: null,
      observedAt: AT,
      extra: 1,
    }),
  );
  for (const status of ['applied', 'sameCommand']) {
    assert.ok(accepts(freezeReceiptSchema, { status, version: '1' }));
  }
  assert.ok(!accepts(freezeReceiptSchema, { status: 'set', version: '1' }));
  assert.ok(!accepts(freezeReceiptSchema, { status: 'applied', version: '0' }));
});

const totals = {
  allowanceMicrousd: null,
  spentMicrousd: '0',
  provisionalMicrousd: '0',
};
const account = {
  spentTodayMicrousd: '0',
  userId: 'player',
  createdAt: AT,
  frozen: false,
  modes: { scripted: totals, live: totals },
};
const page = (accounts: readonly object[]) => ({
  accounts,
  next: null,
  observedAt: AT,
});

test('AD-17 a page of Usage accounts holds at most 50 and no identity fact', () => {
  const many = Array.from({ length: 51 }, () => account);
  assert.ok(accepts(usageAccountsSchema, page(many.slice(0, 50))));
  assert.ok(!accepts(usageAccountsSchema, page(many)));
  assert.ok(!accepts(usageAccountsSchema, page([{ ...account, name: 'Ada' }])));
  assert.ok(accepts(usageAccountsQuerySchema, {}));
  const position = { spentTodayMicrousd: '7', userId: 'player' };
  assert.ok(
    accepts(usageAccountsQuerySchema, { cursor: JSON.stringify(position) }),
  );
  for (const cursor of ['', 'player', '{"userId":"player"}']) {
    assert.ok(!accepts(usageAccountsQuerySchema, { cursor }), cursor);
  }
  assert.ok(!accepts(usageAccountsQuerySchema, { before: 'x' }));
});

test('AD-73 AD-40 an account’s freeze answer says which account, or that there is none', () => {
  const missing = {
    status: 'missingAccount',
    platformFreeze: null,
    observedAt: AT,
  };
  assert.ok(accepts(accountFreezeSchema, missing));
  assert.ok(
    accepts(accountFreezeSchema, {
      ...missing,
      status: 'account',
      accountId: '33333333-3333-4333-8333-333333333333',
      accountFreeze: null,
    }),
  );
  assert.ok(!accepts(accountFreezeSchema, { ...missing, status: 'account' }));
});
