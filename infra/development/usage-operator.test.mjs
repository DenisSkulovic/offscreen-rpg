// The local operator's Usage actions against an in-memory stand-in for the built
// `@offscreen/usage/administration` module, and once against a disposable PostgreSQL.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  findHeldAttempt,
  fundScriptedAccount,
  provisionLive,
  provisionScripted,
  resolveHeldAttempt,
} from './usage-operator.mjs';
import * as operator from './usage-operator.mjs';

const USD = 1_000_000n;
const parseUsd = (text) => operator.parseUsd(text);

/**
 * Usage as the scripts see it: accounts, limits with `setLimit`'s versioning, attempts and
 * the finance transaction. `db` doubles as the transaction.
 */
function fakeUsage({
  accounts = [],
  limits = {},
  attempts = [],
  operations = [],
  retired = {},
} = {}) {
  const state = {
    accounts: accounts.map((a) => ({ ...a })),
    limits: new Map(Object.entries(limits)),
    retired: new Map(Object.entries(retired)),
    resolved: [],
  };
  const key = (mode, accountId, window) =>
    `${mode}:${accountId ?? 'platform'}:${window}`;
  const rows = (list) => ({ rows: list, rowCount: list.length });
  const db = {
    async execute(text) {
      if (/from usage_account/i.test(text)) {
        return rows(
          state.accounts.filter((a) => a.enabled).map(({ id }) => ({ id })),
        );
      }
      throw new Error(`unexpected query: ${text}`);
    },
    $client: {
      async query(text, [effectId]) {
        // The stored version of the account's live allowance, retired or not.
        if (/from usage_limit/i.test(text)) {
          const owner = state.accounts.find((a) => a.userId === effectId)?.id;
          const k = `live:${owner}:lifetime`;
          const version =
            state.retired.get(k) ?? (state.limits.has(k) ? 1 : undefined);
          return rows(version === undefined ? [] : [{ version }]);
        }
        assert.match(text, /from usage_attempt/i);
        return rows(
          attempts
            .filter((a) => a.effectId === effectId)
            .map((a) => ({
              attemptId: a.attemptId,
              operationId: a.operationId,
            })),
        );
      },
    },
  };
  const usage = {
    async financeTransaction(on, body) {
      assert.equal(on, db);
      const before = {
        accounts: structuredClone(state.accounts),
        limits: new Map(state.limits),
      };
      try {
        return { status: 'committed', value: await body(db, 'fin') };
      } catch (error) {
        Object.assign(state, before);
        throw error;
      }
    },
    async createAccount(_tx, _fin, userId) {
      let account = state.accounts.find((a) => a.userId === userId);
      if (!account) {
        account = { id: randomUUID(), userId, enabled: true };
        state.accounts.push(account);
      }
      return {
        status: 'account',
        accountId: account.id,
        enabled: account.enabled,
      };
    },
    async setAccountEnabled(_tx, _fin, { accountId, enabled }) {
      state.accounts.find((a) => a.id === accountId).enabled = enabled;
      return { status: 'updated' };
    },
    async setLimit(_tx, _fin, input) {
      assert.match(input.changeId, /^[0-9a-f-]{36}$/);
      assert.ok(input.operatorId && input.reason);
      assert.deepEqual(input.scope, {
        source: null,
        provider: null,
        item: null,
      });
      const k = key(input.mode, input.accountId, input.window);
      const known = state.limits.has(k) || state.retired.has(k);
      if (known !== (input.expectedVersion !== null)) {
        return { status: 'denied', reason: 'version_mismatch' };
      }
      state.limits.set(k, input.amountMicrousd);
      return { status: 'set', version: (input.expectedVersion ?? 0) + 1 };
    },
    async readPlatformLimits(_db, { mode }) {
      return {
        mode,
        limits: [...state.limits]
          .map(([k, amount]) => [k.split(':'), amount])
          .filter(([[m, owner]]) => m === mode && owner === 'platform')
          .map(([[, , window], amount]) => ({
            accountId: null,
            scope: { source: null, provider: null, item: null },
            window,
            limitMicrousd: amount,
          })),
      };
    },
    async readAccountUsage(_db, { userId, mode }) {
      const account = state.accounts.find((a) => a.userId === userId);
      if (!account) return { status: 'account_missing' };
      const limit = (scope, window, amount) => ({
        accountId: scope === 'platform' ? null : account.id,
        scope: { source: null, provider: null, item: null },
        window,
        version: 1,
        limitMicrousd: amount,
      });
      const limits = [...state.limits]
        .map(([k, amount]) => [k.split(':'), amount])
        .filter(
          ([[m, owner]]) =>
            m === mode && (owner === 'platform' || owner === account.id),
        )
        .map(([[, owner, window], amount]) => limit(owner, window, amount));
      return {
        status: 'account',
        accountId: account.id,
        enabled: account.enabled,
        mode,
        limits,
      };
    },
    async readOperation(_db, { operationId }) {
      return operations.find((o) => o.operationId === operationId);
    },
    async resolveAttempt(_tx, _fin, input) {
      state.resolved.push(input);
      return { status: 'settled', flags: [] };
    },
  };
  return { usage, db, state, key };
}

test('provision-scripted sets the scripted platform limits and every enabled account its allowance, once', async () => {
  const f = fakeUsage({
    accounts: [
      { id: 'a1', userId: 'u1', enabled: true },
      { id: 'a2', userId: 'u2', enabled: false },
    ],
    limits: { 'live:platform:lifetime': 7n },
  });
  assert.equal(await provisionScripted(f.usage, f.db), 3);
  assert.equal(f.state.limits.get('scripted:platform:lifetime'), 1000n * USD);
  assert.equal(f.state.limits.get('scripted:platform:day'), 1000n * USD);
  assert.equal(f.state.limits.get('scripted:a1:lifetime'), 20n * USD);
  assert.equal(
    f.state.limits.has('scripted:a2:lifetime'),
    false,
    'a disabled account gets nothing',
  );
  assert.equal(
    f.state.limits.get('live:platform:lifetime'),
    7n,
    'live is never touched',
  );
  assert.equal(f.state.limits.size, 4);

  f.state.limits.set('scripted:a1:lifetime', 5n);
  assert.equal(
    await provisionScripted(f.usage, f.db),
    0,
    'a rerun changes nothing',
  );
  assert.equal(
    f.state.limits.get('scripted:a1:lifetime'),
    5n,
    'an existing limit is never replaced',
  );
});

test('the end-to-end harness funds a fresh user with an enabled account and a scripted allowance', async () => {
  const f = fakeUsage();
  const accountId = await fundScriptedAccount(f.usage, f.db, 'u1');
  assert.deepEqual(f.state.accounts, [
    { id: accountId, userId: 'u1', enabled: true },
  ]);
  assert.equal(f.state.limits.get(`scripted:${accountId}:lifetime`), 20n * USD);
  assert.equal(f.state.limits.size, 1);
});

test('DEV-18 provision-live creates an absent account and sets no live limit', async () => {
  const f = fakeUsage();
  const result = await provisionLive(f.usage, f.db, 'u1');
  const [account] = f.state.accounts;
  assert.deepEqual(result, {
    accountId: account.id,
    created: true,
    limitsSet: 0,
  });
  assert.equal(account.enabled, true);
  assert.equal(f.state.limits.size, 0);
});

test('DEV-18 provision-live sets the live allowance to a given amount, replacing an earlier one', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: true }],
    limits: { 'live:a1:lifetime': 0n },
  });
  await provisionLive(f.usage, f.db, 'u1', parseUsd('2.5'));
  assert.equal(f.state.limits.get('live:a1:lifetime'), 2_500_000n);
  assert.equal(f.state.limits.size, 1);
  assert.equal(parseUsd('1'), USD);
  for (const bad of ['', '-1', '1.2345678', '1e3', 'one']) {
    assert.throws(() => parseUsd(bad), /amount in USD/);
  }
});

test('provision-live also gives the account its scripted allowance once scripted play is provisioned', async () => {
  const f = fakeUsage({
    limits: { 'scripted:platform:lifetime': 1n, 'scripted:platform:day': 1n },
  });
  const { accountId, limitsSet } = await provisionLive(f.usage, f.db, 'u1');
  assert.equal(limitsSet, 1);
  assert.equal(f.state.limits.get(`scripted:${accountId}:lifetime`), 20n * USD);
});

test('provision-live reuses an existing account and limits and never replaces them', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: true }],
    limits: { 'live:a1:lifetime': 3n },
  });
  assert.deepEqual(await provisionLive(f.usage, f.db, 'u1'), {
    accountId: 'a1',
    created: false,
    limitsSet: 0,
  });
  assert.equal(f.state.limits.get('live:a1:lifetime'), 3n);
  assert.equal(f.state.accounts.length, 1);
});

test('DEV-18 provision-live sets an allowance again after it was retired', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: true }],
    retired: { 'live:a1:lifetime': 2 },
  });
  await provisionLive(f.usage, f.db, 'u1', USD);
  assert.equal(f.state.limits.get('live:a1:lifetime'), USD);
});

test('DEV-18 provision-live enables a disabled account', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: false }],
  });
  await provisionLive(f.usage, f.db, 'u1');
  assert.equal(f.state.accounts[0].enabled, true);
});

test('DEV-18 DEV-19 the operator has no activation step and asks for nothing to be typed', () => {
  for (const name of ['activateLive', 'activationDigest', 'confirmTyped']) {
    assert.equal(name in operator, false, name);
  }
});

const heldAttempt = (overrides = {}) => ({
  attemptId: 'at1',
  state: 'authorized',
  provider: 'openrouter',
  host: 'openai',
  item: 'openai/gpt-4o-mini',
  effectId: 'gen-1',
  flags: ['unknown_outcome'],
  ...overrides,
});
const liveOperation = (attempt, mode = 'live') => ({
  operationId: 'op1',
  mode,
  accountId: 'a1',
  storyId: 's1',
  attempts: [attempt],
});
const supplierReceipt = {
  kind: 'ok',
  generationId: 'gen-1',
  totalCostLexeme: '0.000123456',
  tokens: { prompt: 10, completion: 20 },
};

test('reconcile finds the one held live attempt with the effect id', async () => {
  const attempt = heldAttempt();
  const f = fakeUsage({
    attempts: [{ attemptId: 'at1', operationId: 'op1', effectId: 'gen-1' }],
    operations: [liveOperation(attempt)],
  });
  const found = await findHeldAttempt(f.usage, f.db, 'gen-1');
  assert.equal(found.attempt, attempt);
  assert.equal(found.operation.operationId, 'op1');
  await assert.rejects(
    findHeldAttempt(f.usage, f.db, 'gen-2'),
    /no usage attempt has effect id/,
  );
});

test('reconcile refuses an attempt that is not a held live one', async () => {
  for (const [operation, message] of [
    [liveOperation(heldAttempt({ state: 'settled' })), /settled, not held/],
    [liveOperation(heldAttempt(), 'scripted'), /not a live attempt/],
    [liveOperation(heldAttempt({ provider: 'scripted' })), /not openrouter/],
    [liveOperation(heldAttempt({ host: null })), /no recorded execution host/],
  ]) {
    const f = fakeUsage({
      attempts: [{ attemptId: 'at1', operationId: 'op1', effectId: 'gen-1' }],
      operations: [operation],
    });
    await assert.rejects(findHeldAttempt(f.usage, f.db, 'gen-1'), message);
  }
});

test('reconcile settles the held attempt with the supplier charge as operator evidence', async () => {
  const f = fakeUsage();
  const result = await resolveHeldAttempt(f.usage, f.db, {
    attempt: heldAttempt(),
    receipt: supplierReceipt,
    operatorId: 'op-local',
  });
  assert.deepEqual(result, { status: 'settled', flags: [] });
  assert.equal(f.state.resolved.length, 1);
  const [input] = f.state.resolved;
  assert.equal(input.attemptId, 'at1');
  assert.equal(input.operatorId, 'op-local');
  assert.ok(input.reason.length > 0);
  assert.deepEqual(input.outcome, {
    kind: 'charged',
    costUsd: '0.000123456',
    effectId: 'gen-1',
    measurements: { input_tokens: 10, output_tokens: 20 },
  });
});

test('reconcile writes nothing when the supplier record is for another generation or Usage refuses', async () => {
  const f = fakeUsage();
  await assert.rejects(
    resolveHeldAttempt(f.usage, f.db, {
      attempt: heldAttempt(),
      receipt: { ...supplierReceipt, generationId: 'gen-9' },
      operatorId: 'op-local',
    }),
    /does not match/,
  );
  assert.equal(f.state.resolved.length, 0);
  f.usage.resolveAttempt = async () => ({
    status: 'denied',
    reason: 'not_authorized',
  });
  await assert.rejects(
    resolveHeldAttempt(f.usage, f.db, {
      attempt: heldAttempt(),
      receipt: supplierReceipt,
      operatorId: 'op-local',
    }),
    /not_authorized/,
  );
});

const REPO = join(dirname(fileURLToPath(import.meta.url)), '../..');
const USAGE = join(REPO, 'packages/commerce/usage');

test(
  'DEV-18 provisioning against the real Usage ledger',
  {
    skip:
      process.env.USAGE_TEST_ADMIN_URL === undefined
        ? 'USAGE_TEST_ADMIN_URL (a disposable PostgreSQL) required'
        : false,
  },
  async () => {
    const fixture = join(USAGE, 'build/test/fixtures/database.js');
    const administration = join(USAGE, 'dist/src/account-administration.js');
    assert.ok(
      existsSync(fixture),
      'run: pnpm --filter @offscreen/usage exec tsc -p tsconfig.test.json',
    );
    assert.ok(
      existsSync(administration),
      'run: pnpm --filter @offscreen/usage build',
    );
    const { createTestDatabase } = await import(pathToFileURL(fixture).href);
    const usage = await import(pathToFileURL(administration).href);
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
      await usage.financeTransaction(db, (tx, fin) =>
        usage.retireLimit(tx, fin, {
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
      assert.deepEqual(await limits(), [
        'live:account:lifetime=2000000',
        'scripted:account:lifetime=20000000',
        'scripted:platform:day=1000000000',
        'scripted:platform:lifetime=1000000000',
      ]);
    } finally {
      await database.close();
    }
  },
);
