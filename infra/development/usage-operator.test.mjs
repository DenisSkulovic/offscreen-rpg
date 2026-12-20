// The local operator's Usage actions against an in-memory stand-in for the built
// `@offscreen/usage/administration` module, and once against a disposable PostgreSQL.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join, dirname } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  activateLive,
  activationDigest,
  findHeldAttempt,
  missingLivePlatformLimits,
  fundScriptedAccount,
  provisionLive,
  provisionScripted,
  readLivePlatformLimits,
  resolveHeldAttempt,
} from './usage-operator.mjs';

const USD = 1_000_000n;

/**
 * Usage as the scripts see it: accounts, limits with `setLimit`'s versioning, attempts and
 * the finance transaction. `db` doubles as the transaction.
 */
function fakeUsage({
  accounts = [],
  limits = {},
  attempts = [],
  operations = [],
} = {}) {
  const state = {
    accounts: accounts.map((a) => ({ ...a })),
    limits: new Map(Object.entries(limits)),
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
        account = { id: randomUUID(), userId, enabled: false };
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
      if (state.limits.has(k) !== (input.expectedVersion !== null)) {
        return { status: 'denied', reason: 'version_mismatch' };
      }
      state.limits.set(k, input.amountMicrousd);
      return { status: 'set', version: 1 };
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

test('provision-live gives a user an enabled account with a zero live allowance and no platform limit', async () => {
  const f = fakeUsage();
  const result = await provisionLive(f.usage, f.db, 'u1');
  const [account] = f.state.accounts;
  assert.deepEqual(result, {
    accountId: account.id,
    created: true,
    limitsSet: 1,
  });
  assert.equal(account.enabled, true);
  assert.equal(f.state.limits.get(`live:${account.id}:lifetime`), 0n);
  assert.deepEqual(
    [...f.state.limits.keys()],
    [`live:${account.id}:lifetime`],
    'no platform limit',
  );
});

test('provision-live also gives the account its scripted allowance once scripted play is provisioned', async () => {
  const f = fakeUsage({
    limits: { 'scripted:platform:lifetime': 1n, 'scripted:platform:day': 1n },
  });
  const { accountId, limitsSet } = await provisionLive(f.usage, f.db, 'u1');
  assert.equal(limitsSet, 2);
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

test('provision-live refuses a disabled account and changes nothing', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: false }],
  });
  await assert.rejects(
    provisionLive(f.usage, f.db, 'u1'),
    /disabled; enable it deliberately/,
  );
  assert.equal(f.state.accounts[0].enabled, false);
  assert.equal(f.state.limits.size, 0);
});

test('activate-live sets the approved live platform limits where absent and keeps existing ones', async () => {
  const f = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: true }],
    limits: { 'scripted:platform:day': 9n },
  });
  assert.deepEqual(await readLivePlatformLimits(f.usage, f.db), {});
  assert.deepEqual(missingLivePlatformLimits({}), { lifetime: USD, day: USD });
  assert.deepEqual(missingLivePlatformLimits({ day: 5n }), { lifetime: USD });
  assert.deepEqual(await activateLive(f.usage, f.db), ['lifetime', 'day']);
  assert.equal(f.state.limits.get('live:platform:lifetime'), USD);
  assert.equal(f.state.limits.get('live:platform:day'), USD);
  assert.deepEqual(await readLivePlatformLimits(f.usage, f.db), {
    lifetime: USD,
    day: USD,
  });

  const partial = fakeUsage({
    accounts: [{ id: 'a1', userId: 'u1', enabled: true }],
    limits: { 'live:platform:day': 5n },
  });
  assert.deepEqual(await activateLive(partial.usage, partial.db), ['lifetime']);
  assert.equal(
    partial.state.limits.get('live:platform:day'),
    5n,
    'an existing limit is never changed',
  );
  assert.deepEqual(
    await activateLive(partial.usage, partial.db),
    [],
    'a rerun changes nothing',
  );
});

test('activation reads the platform limits without any account', async () => {
  const f = fakeUsage();
  assert.deepEqual(await readLivePlatformLimits(f.usage, f.db), {});
});

test('the activation approval names the database and the amounts it sets', () => {
  const target = { project: 'p', database: 'game', role: 'game_migrate' };
  const digest = activationDigest(target, { lifetime: USD, day: USD });
  assert.match(digest, /^[0-9a-f]{64}$/);
  assert.equal(activationDigest(target, { lifetime: USD, day: USD }), digest);
  assert.notEqual(
    activationDigest({ ...target, project: 'q' }, { lifetime: USD, day: USD }),
    digest,
  );
  assert.notEqual(activationDigest(target, { lifetime: USD }), digest);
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
  'provisioning and activation against the real Usage ledger',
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
      assert.equal(live.limitsSet, 2);
      assert.deepEqual(await provisionLive(usage, db, userId), {
        ...live,
        created: false,
        limitsSet: 0,
      });
      assert.equal(await provisionScripted(usage, db), 0);
      assert.deepEqual(await activateLive(usage, db), ['lifetime', 'day']);
      assert.deepEqual(await activateLive(usage, db), []);
      assert.deepEqual(await limits(), [
        'live:account:lifetime=0',
        'live:platform:day=1000000',
        'live:platform:lifetime=1000000',
        'scripted:account:lifetime=20000000',
        'scripted:platform:day=1000000000',
        'scripted:platform:lifetime=1000000000',
      ]);

      const other = randomUUID();
      await usage.financeTransaction(db, (tx, fin) =>
        usage.createAccount(tx, fin, other),
      );
      await assert.rejects(provisionLive(usage, db, other), /disabled/);
    } finally {
      await database.close();
    }
  },
);
