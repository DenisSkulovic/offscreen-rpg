// The local operator's Usage actions against an in-memory stand-in for Usage's administration.
import assert from 'node:assert/strict';
import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'vitest';
import * as operator from './usage-operator.ts';
import type {
  LimitChange,
  OperatorDatabase,
  UsageAdministration,
} from './usage-administration.ts';

const { fundScriptedAccount, parseUsd, provisionLive, provisionScripted } =
  operator;

const USD = 1_000_000n;

const ALL_USAGE = { source: null, provider: null, item: null };

const limitKey = ({ mode, accountId, window }: LimitChange) =>
  `${mode}:${accountId ?? 'platform'}:${window}`;

/** Usage as the actions see it: accounts, and limits with `setLimit`'s versioning. */
class FakeUsage {
  readonly accounts: { id: string; userId: string }[];
  readonly limits: Map<string, bigint>;
  /** Versions of retired limits. */
  readonly retired: Map<string, number>;

  constructor({
    accounts = [],
    limits = {},
    retired = {},
  }: {
    accounts?: { id: string; userId: string }[];
    limits?: Record<string, bigint>;
    retired?: Record<string, number>;
  } = {}) {
    this.accounts = accounts;
    this.limits = new Map(Object.entries(limits));
    this.retired = new Map(Object.entries(retired));
  }

  readonly db: OperatorDatabase = {
    execute: (statement) => {
      assert.match(statement, /from usage_account/);
      return Promise.resolve({ rows: this.accounts.map(({ id }) => ({ id })) });
    },
    $client: {
      // The stored version of the user's live allowance, retired or not.
      query: (statement, [userId]) => {
        assert.match(statement, /from usage_limit/);
        const key = `live:${String(this.idOf(userId))}:lifetime`;
        const version =
          this.retired.get(key) ?? (this.limits.has(key) ? 1 : undefined);
        return Promise.resolve({
          rows: version === undefined ? [] : [{ version }],
        });
      },
    },
  };

  readonly usage: UsageAdministration = {
    finance: {
      financeTransaction: async (db, payer, body) => {
        assert.equal(db, this.db);
        // An operator's change moves nobody's money.
        assert.equal(payer, 'nobody');
        return { kind: 'committed', value: await body(db, 'fin') };
      },
    },
    accounts: {
      createAccount: (_tx, _fin, userId) => {
        const accountId = this.idOf(userId) ?? randomUUID();
        if (this.idOf(userId) === undefined) {
          this.accounts.push({ id: accountId, userId });
        }
        return Promise.resolve({ kind: 'account', accountId });
      },
    },
    limits: {
      setLimit: (_tx, _fin, change) => {
        assert.match(change.changeId, /^[0-9a-f-]{36}$/);
        assert.ok(change.operatorId !== '' && change.reason !== '');
        assert.deepEqual(change.scope, ALL_USAGE);
        const key = limitKey(change);
        const known = this.limits.has(key) || this.retired.has(key);
        if (known !== (change.expectedVersion !== null)) {
          return Promise.resolve({
            kind: 'refused',
            code: 'version_mismatch',
          });
        }
        this.limits.set(key, change.amountMicrousd);
        return Promise.resolve({ kind: 'set' });
      },
    },
    reports: {
      readPlatformLimits: (_db, { mode }) =>
        Promise.resolve({
          limits: [...this.limits]
            .filter(([key]) => key.startsWith(`${mode}:platform:`))
            .map(([key, limitMicrousd]) => ({
              scope: ALL_USAGE,
              window: key.split(':')[2] ?? '',
              limitMicrousd,
            })),
        }),
      readAccountUsage: (_db, { userId }) =>
        Promise.resolve({
          kind: this.idOf(userId) === undefined ? 'account_missing' : 'account',
        }),
    },
  };

  private idOf(userId: unknown): string | undefined {
    return this.accounts.find((account) => account.userId === userId)?.id;
  }
}

test('DEV-21 provision-scripted sets the scripted platform limits and every account its allowance, and leaves live alone', async () => {
  const fake = new FakeUsage({
    accounts: [
      { id: 'a1', userId: 'u1' },
      { id: 'a2', userId: 'u2' },
    ],
    limits: { 'live:platform:lifetime': 7n },
  });
  assert.equal(await provisionScripted(fake.usage, fake.db), 4);
  assert.deepEqual(Object.fromEntries(fake.limits), {
    'live:platform:lifetime': 7n,
    'scripted:platform:lifetime': 1000n * USD,
    'scripted:platform:day': 1000n * USD,
    'scripted:a1:lifetime': 20n * USD,
    'scripted:a2:lifetime': 20n * USD,
  });
});

test('DEV-21 provision-scripted again changes nothing, also where a limit was changed since', async () => {
  const fake = new FakeUsage({ accounts: [{ id: 'a1', userId: 'u1' }] });
  await provisionScripted(fake.usage, fake.db);
  fake.limits.set('scripted:a1:lifetime', 5n);
  assert.equal(await provisionScripted(fake.usage, fake.db), 0);
  assert.equal(fake.limits.get('scripted:a1:lifetime'), 5n);
});

test('the end-to-end harness funds a fresh user with an account and a scripted allowance', async () => {
  const fake = new FakeUsage();
  const accountId = await fundScriptedAccount(fake.usage, fake.db, 'u1');
  assert.deepEqual(fake.accounts, [{ id: accountId, userId: 'u1' }]);
  assert.deepEqual(Object.fromEntries(fake.limits), {
    [`scripted:${accountId}:lifetime`]: 20n * USD,
  });
});

test('DEV-18 AN-36 provision-live asks the sign-in package for the user of an email', async () => {
  const asked: string[] = [];
  const users = {
    findUserIdByEmail: async (email: string) => {
      asked.push(email);
      return await Promise.resolve(
        email === 'ada@example.test' ? 'u1' : undefined,
      );
    },
  };

  // Read as unknown, so that a module without the function fails this case alone.
  const imported: unknown = await import('./usage-operator.ts');
  const { signedUpUserId } = z
    .object({
      signedUpUserId: z.custom<
        (from: typeof users, email: string) => Promise<string>
      >((value) => typeof value === 'function'),
    })
    .parse(imported);

  assert.equal(await signedUpUserId(users, 'ada@example.test'), 'u1');
  await assert.rejects(
    signedUpUserId(users, 'nobody@example.test'),
    /no signed-up user has that email/,
  );
  assert.deepEqual(asked, ['ada@example.test', 'nobody@example.test']);
});

test('DEV-18 provision-live creates an absent account and sets no live limit', async () => {
  const fake = new FakeUsage();
  const result = await provisionLive(fake.usage, fake.db, 'u1');
  assert.deepEqual(result, {
    accountId: fake.accounts[0]?.id,
    created: true,
    limitsSet: 0,
  });
  assert.equal(fake.limits.size, 0);
});

test('DEV-18 provision-live sets the live allowance to a given amount, replacing an earlier one', async () => {
  const fake = new FakeUsage({
    accounts: [{ id: 'a1', userId: 'u1' }],
    limits: { 'live:a1:lifetime': 0n },
  });
  await provisionLive(fake.usage, fake.db, 'u1', 2_500_000n);
  assert.deepEqual(Object.fromEntries(fake.limits), {
    'live:a1:lifetime': 2_500_000n,
  });
});

test.each([
  ['1', USD],
  ['2.5', 2_500_000n],
  ['0.000001', 1n],
])('DEV-18 an amount in USD is read exactly: %s', (text, amount) => {
  assert.equal(parseUsd(text), amount);
});

test.each(['', '-1', '1.2345678', '1e3', 'one'])(
  'DEV-18 anything else than an amount in USD is refused: "%s"',
  (text) => {
    assert.throws(() => parseUsd(text), /amount in USD/);
  },
);

test('provision-live also gives the account its scripted allowance once scripted play is provisioned', async () => {
  const fake = new FakeUsage({
    limits: { 'scripted:platform:lifetime': 1n, 'scripted:platform:day': 1n },
  });
  const { accountId, limitsSet } = await provisionLive(
    fake.usage,
    fake.db,
    'u1',
  );
  assert.equal(limitsSet, 1);
  assert.equal(fake.limits.get(`scripted:${accountId}:lifetime`), 20n * USD);
});

test('provision-live reuses an existing account and limits and never replaces them', async () => {
  const fake = new FakeUsage({
    accounts: [{ id: 'a1', userId: 'u1' }],
    limits: { 'live:a1:lifetime': 3n },
  });
  assert.deepEqual(await provisionLive(fake.usage, fake.db, 'u1'), {
    accountId: 'a1',
    created: false,
    limitsSet: 0,
  });
  assert.equal(fake.limits.get('live:a1:lifetime'), 3n);
  assert.equal(fake.accounts.length, 1);
});

test('DEV-18 provision-live sets an allowance again after it was retired', async () => {
  const fake = new FakeUsage({
    accounts: [{ id: 'a1', userId: 'u1' }],
    retired: { 'live:a1:lifetime': 2 },
  });
  await provisionLive(fake.usage, fake.db, 'u1', USD);
  assert.equal(fake.limits.get('live:a1:lifetime'), USD);
});

test('DEV-18 the operator has no activation step and asks for nothing to be typed', () => {
  for (const name of ['activateLive', 'activationDigest', 'confirmTyped']) {
    assert.ok(!(name in operator), name);
  }
});

test('DEV-18 AN-36 each provisioning command builds the packages its script loads', () => {
  const actions = readFileSync(
    new URL('../../scripts/dev-actions.sh', import.meta.url),
    'utf8',
  );
  const builds = [
    ...actions.matchAll(
      /provision-(?:scripted|live)\)\n(?:(?!;;)[\s\S])*?turbo run build (.*)\n/g,
    ),
  ].map((match) => match[1]);
  assert.equal(builds.length, 2);
  for (const build of builds) {
    assert.match(build ?? '', /@offscreen\/usage/);
    assert.match(build ?? '', /@offscreen\/authn/);
  }
});

test('no command settles a held generation by hand: the Worker corrects costs from the records', () => {
  const actions = readFileSync(
    new URL('../../scripts/dev-actions.sh', import.meta.url),
    'utf8',
  );
  assert.doesNotMatch(actions, /reconcile-held/);
  assert.deepEqual(
    readdirSync(new URL('.', import.meta.url)).filter((name) =>
      name.startsWith('reconcile-held'),
    ),
    [],
  );
  for (const name of ['findHeldAttempt', 'resolveHeldAttempt']) {
    assert.ok(!(name in operator), name);
  }
});
