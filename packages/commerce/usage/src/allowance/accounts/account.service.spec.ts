import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import {
  FREEZE_INSERT,
  HELD,
  makeAccountFreezeRead,
  makeAccountRead,
  makeCreation,
  makePayerRead,
  makePlatformFreezeRead,
  makeRecordRead,
} from '../../../test/fixtures/account-statements.js';
import {
  ACCOUNT,
  CHANGE,
  recorded,
} from '../../../test/fixtures/freeze-ledger.js';
import {
  afterLock,
  LOCK_IN_BODY,
  underLock,
  underNobodysLock,
} from '../../../test/fixtures/under-lock.js';
import { listWrites } from '../../../test/fixtures/written-rows.js';
import { FinanceLockRepository } from '../../transaction/finance-lock.repository.js';
import { PayerNotHeld } from '../../transaction/payer.errors.js';
import { AccountRepository } from './account.repository.js';
import type { SetFreezeInput } from './account.schema.js';
import { AccountService } from './account.service.js';

function makeFreeze(changes: Partial<SetFreezeInput> = {}): SetFreezeInput {
  return {
    changeId: CHANGE,
    accountId: ACCOUNT,
    frozen: true,
    expectedVersion: null,
    operatorId: 'operator',
    reason: 'why',
    ...changes,
  };
}

function setup(script: readonly ExpectedStatement[] = []) {
  const { db, queries } = scriptedDatabase([...script, ...LOCK_IN_BODY]);
  const accountService = new AccountService(
    new AccountRepository(),
    new FinanceLockRepository(),
  );
  return { accountService, db, queries, writes: () => listWrites(queries()) };
}

test('USG-1 USG-197 the payer is the account of the user, which the transaction holds already, whatever a freeze says', async () => {
  const { accountService, db } = setup([makePayerRead(HELD)]);

  const payer = await underLock(db, (tx, fin) =>
    accountService.lockPayer(tx, fin, 'user-1'),
  );

  expect(payer).toStrictEqual({ kind: 'payer', accountId: ACCOUNT });
});

test('USG-76 a user without a paying account is refused as payer', async () => {
  const { accountService, db } = setup([makePayerRead([])]);

  const payer = await underLock(db, (tx, fin) =>
    accountService.lockPayer(tx, fin, 'user-1'),
  );

  expect(payer).toStrictEqual({ kind: 'refused', code: 'payer_missing' });
});

test('USG-303 a user whose account the transaction does not hold is a defect', async () => {
  const { accountService, db } = setup([makePayerRead(HELD)]);

  const asking = underNobodysLock(db, (tx, fin) =>
    accountService.lockPayer(tx, fin, 'user-1'),
  );

  await expect(asking).rejects.toStrictEqual(new PayerNotHeld(ACCOUNT));
});

test('USG-2 USG-78 USG-261 an account is added unless the user has one, no freeze is written, and the user’s account is answered', async () => {
  const { accountService, db, writes } = setup(makeCreation(HELD));

  const created = await underLock(db, (tx, fin) =>
    accountService.createAccount(tx, fin, 'user-1'),
  );

  expect(created).toStrictEqual({ kind: 'account', accountId: ACCOUNT });
  expect(writes()).toHaveLength(1);
  expect(writes()[0]).toMatchObject({
    write: 'insert usage_account',
    row: { user_id: 'user-1' },
  });
});

test('USG-2 an account that is neither added nor found is a defect', async () => {
  const { accountService, db } = setup(makeCreation([]));

  const creating = underLock(db, (tx, fin) =>
    accountService.createAccount(tx, fin, 'user-1'),
  );

  await expect(creating).rejects.toThrow(
    'the account was neither inserted nor found',
  );
});

test.each([{ method: 'lockPayer' }, { method: 'createAccount' }] as const)(
  'USG-46 USG-269 $method refuses a user outside the bounds before any statement',
  async ({ method }) => {
    const { accountService, db, queries } = setup();

    const answer = await underLock(
      db,
      async (tx, fin) => await accountService[method](tx, fin, ''),
    );

    expect(answer).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
    expect(queries()).toStrictEqual([]);
  },
);

test('USG-69 USG-190 the first freeze of an account gets version 1 and is recorded with who froze it and why', async () => {
  const { accountService, db, writes } = setup([
    makeRecordRead([]),
    makeAccountRead(HELD),
    makeAccountFreezeRead([]),
    FREEZE_INSERT,
  ]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  expect(answer).toStrictEqual({ kind: 'set', version: 1 });
  expect(writes()).toStrictEqual([
    {
      write: 'insert usage_freeze_change',
      row: {
        change_id: CHANGE,
        account_id: ACCOUNT,
        version: 1,
        frozen: true,
        operator_id: 'operator',
        reason: 'why',
        changed_at: 'default',
      },
    },
  ]);
});

test('USG-69 USG-190 a later change of the platform’s freeze gets the next version and is recorded for no account', async () => {
  const { accountService, db, writes } = setup([
    makeRecordRead([]),
    makePlatformFreezeRead([recorded({ version: 3, account_id: null })]),
    FREEZE_INSERT,
  ]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(
      tx,
      fin,
      makeFreeze({ accountId: null, frozen: false, expectedVersion: 3 }),
    ),
  );

  expect(answer).toStrictEqual({ kind: 'set', version: 4 });
  expect(writes()).toStrictEqual([
    {
      write: 'insert usage_freeze_change',
      row: {
        change_id: CHANGE,
        account_id: null,
        version: 4,
        frozen: false,
        operator_id: 'operator',
        reason: 'why',
        changed_at: 'default',
      },
    },
  ]);
});

test('USG-308 USG-313 a freeze holds the freeze lock alone, waited for briefly, before it looks its change up', async () => {
  const { accountService, db, queries } = setup([makeRecordRead([recorded()])]);

  await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  expect(queries().map(({ text }) => text)).toStrictEqual([
    expect.stringMatching(/current_setting\('lock_timeout'\)/),
    expect.stringMatching(/pg_advisory_xact_lock\(\$1\)/),
    expect.stringMatching(/set_config\('lock_timeout'/),
    expect.stringMatching(/"change_id" = \$1/),
  ]);
});

test('USG-192 USG-261 a repeated freeze change answers with its version and writes nothing', async () => {
  const { accountService, db, writes } = setup([makeRecordRead([recorded()])]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  expect(answer).toStrictEqual({ kind: 'existing', version: 1 });
  expect(writes()).toStrictEqual([]);
});

test('USG-193 a freeze change identity recorded with another input is a conflict and writes nothing', async () => {
  const { accountService, db, writes } = setup([makeRecordRead([recorded()])]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze({ reason: 'another' })),
  );

  expect(answer).toStrictEqual({ kind: 'conflict' });
  expect(writes()).toStrictEqual([]);
});

test('USG-194 a freeze of an account that does not exist is refused and writes nothing', async () => {
  const { accountService, db, writes } = setup([
    makeRecordRead([]),
    makeAccountRead([]),
    makeAccountFreezeRead([]),
  ]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  expect(answer).toStrictEqual({ kind: 'refused', code: 'account_missing' });
  expect(writes()).toStrictEqual([]);
});

test('USG-191 a freeze change against a version that is not the latest is refused and writes nothing', async () => {
  const { accountService, db, writes } = setup([
    makeRecordRead([]),
    makeAccountRead(HELD),
    makeAccountFreezeRead([recorded()]),
  ]);

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  expect(answer).toStrictEqual({ kind: 'refused', code: 'version_mismatch' });
  expect(writes()).toStrictEqual([]);
});

test('USG-263 USG-269 a freeze change outside the bounds is refused before any statement', async () => {
  const { accountService, db, queries } = setup();

  const answer = await underLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze({ reason: '' })),
  );

  expect(answer).toStrictEqual({ kind: 'refused', code: 'invalid_input' });
  expect(queries()).toStrictEqual([]);
});

test('USG-195 a payer may spend while no freeze was ever recorded', async () => {
  const { accountService, db } = setup([
    makeAccountRead(HELD),
    makePlatformFreezeRead([]),
    makeAccountFreezeRead([]),
  ]);

  const refusal = await underLock(db, (tx) =>
    accountService.checkSpending(tx, ACCOUNT),
  );

  expect(refusal).toBeUndefined();
});

test('USG-70 a payer may spend while the latest changes say that neither freeze holds', async () => {
  const lifted = { version: 2, frozen: false };
  const { accountService, db } = setup([
    makeAccountRead(HELD),
    makePlatformFreezeRead([recorded({ ...lifted, account_id: null })]),
    makeAccountFreezeRead([recorded(lifted)]),
  ]);

  const refusal = await underLock(db, (tx) =>
    accountService.checkSpending(tx, ACCOUNT),
  );

  expect(refusal).toBeUndefined();
});

test.each([
  { platform: 'was never frozen', latest: [] },
  {
    platform: 'is no longer frozen',
    latest: [recorded({ version: 2, frozen: false, account_id: null })],
  },
])(
  'USG-70 a payer whose account is frozen is refused when the platform $platform',
  async ({ latest }) => {
    const { accountService, db } = setup([
      makeAccountRead(HELD),
      makePlatformFreezeRead(latest),
      makeAccountFreezeRead([recorded()]),
    ]);

    const refusal = await underLock(db, (tx) =>
      accountService.checkSpending(tx, ACCOUNT),
    );

    expect(refusal).toBe('frozen');
  },
);

test('USG-70 a payer is refused while the platform is frozen, before its own freeze is read', async () => {
  const { accountService, db } = setup([
    makeAccountRead(HELD),
    makePlatformFreezeRead([recorded({ account_id: null })]),
  ]);

  const refusal = await underLock(db, (tx) =>
    accountService.checkSpending(tx, ACCOUNT),
  );

  expect(refusal).toBe('frozen');
});

test('USG-13 a payer without a stored account is refused', async () => {
  const { accountService, db } = setup([
    makeAccountRead([]),
    makePlatformFreezeRead([]),
    makeAccountFreezeRead([]),
  ]);

  const refusal = await underLock(db, (tx) =>
    accountService.checkSpending(tx, ACCOUNT),
  );

  expect(refusal).toBe('payer_missing');
});

test.each([
  { method: 'lockPayer', input: 'user-1' },
  { method: 'createAccount', input: 'user-1' },
] as const)(
  'USG-44 $method outside its finance transaction is a defect and asks nothing',
  async ({ method, input }) => {
    const { accountService, db, queries } = setup();

    const call = afterLock(
      db,
      async (tx, fin) => await accountService[method](tx, fin, input),
    );

    await expect(call).rejects.toThrow('outside its financeTransaction');
    expect(queries()).toStrictEqual([]);
  },
);

test('USG-44 a freeze change outside its finance transaction is a defect and asks nothing', async () => {
  const { accountService, db, queries } = setup();

  const call = afterLock(db, (tx, fin) =>
    accountService.setFreeze(tx, fin, makeFreeze()),
  );

  await expect(call).rejects.toThrow('outside its financeTransaction');
  expect(queries()).toStrictEqual([]);
});
