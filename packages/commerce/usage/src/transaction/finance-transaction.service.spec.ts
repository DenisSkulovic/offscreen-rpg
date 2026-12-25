import { sql } from 'drizzle-orm';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement, ScriptedAnswer } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { makeDriverError } from '../../test/fixtures/driver-error.js';
import { FinanceLockRepository } from './finance-lock.repository.js';
import { FinanceTransactionService } from './finance-transaction.service.js';

/** The statements that take the lock, granted. */
const LOCKING: readonly ExpectedStatement[] = [
  makeLockSetting([{ previous: '0' }]),
  { statement: 'pg_advisory_xact_lock', times: 1 },
  { statement: /^SELECT set_config\('lock_timeout'/, times: 1 },
];
const FAILED = { kind: 'refused', code: 'transaction_failed' };

/** The first statement of the lock. */
function makeLockSetting(answer: ScriptedAnswer): ExpectedStatement {
  return {
    statement: "current_setting('lock_timeout')",
    answer,
    times: 1,
  };
}

function setup(script: readonly ExpectedStatement[] = LOCKING) {
  const { db, statements } = scriptedDatabase(script);
  return {
    financeTransactionService: new FinanceTransactionService(
      new FinanceLockRepository(),
    ),
    db,
    statements,
  };
}

test('USG-44 a change runs in one transaction, after Usage’s lock is taken, and its value is answered as committed', async () => {
  const { financeTransactionService, db, statements } = setup([
    ...LOCKING,
    { statement: "SELECT 'the change'", times: 1 },
  ]);

  const result = await financeTransactionService.financeTransaction(
    db,
    async (tx) => {
      await tx.execute(sql`
        SELECT
          'the change'
      `);
      return 'done';
    },
  );

  expect(result).toStrictEqual({ kind: 'committed', value: 'done' });
  expect(statements.map(({ text }) => text.trim())).toStrictEqual([
    'begin',
    expect.stringMatching(/current_setting\('lock_timeout'\)/),
    expect.stringMatching(/pg_advisory_xact_lock/),
    expect.stringMatching(/set_config\('lock_timeout'/),
    expect.stringMatching(/'the change'/),
    'commit',
  ]);
});

test('USG-256 a commit that is not acknowledged is commit_unknown, never a refusal', async () => {
  const { financeTransactionService, db } = setup([
    ...LOCKING,
    {
      statement: /^commit$/i,
      answer: new Error('Connection terminated unexpectedly'),
      times: 1,
    },
  ]);

  const result = await financeTransactionService.financeTransaction(db, () =>
    Promise.resolve('done'),
  );

  expect(result).toStrictEqual({ kind: 'commit_unknown' });
});

test('USG-48 a lock that is not granted in time is refused with busy, and the body never runs', async () => {
  const { financeTransactionService, db, statements } = setup([
    makeLockSetting(makeDriverError('55P03')),
  ]);

  const result = await financeTransactionService.financeTransaction(db, () =>
    Promise.reject(new Error('the body ran')),
  );

  expect(result).toStrictEqual({ kind: 'refused', code: 'busy' });
  expect(statements.at(-1)?.text).toBe('rollback');
});

test.each([
  { failure: 'a lock timeout', code: '55P03' },
  { failure: 'a serialization failure', code: '40001' },
])(
  'USG-257 $failure inside the body rolls back and refuses the transaction as failed',
  async ({ code }) => {
    const { financeTransactionService, db, statements } = setup();

    const result = await financeTransactionService.financeTransaction(db, () =>
      Promise.reject(makeDriverError(code)),
    );

    expect(result).toStrictEqual(FAILED);
    expect(statements.at(-1)?.text).toBe('rollback');
  },
);

test('USG-260 what the caller’s body throws rolls back and propagates unchanged', async () => {
  const { financeTransactionService, db, statements } = setup();
  const defect = new TypeError('a defect');

  const running = financeTransactionService.financeTransaction(db, () =>
    Promise.reject(defect),
  );

  await expect(running).rejects.toBe(defect);
  expect(statements.at(-1)?.text).toBe('rollback');
});

test('USG-258 USG-260 an error with a code that is not the database’s propagates as it was thrown', async () => {
  const foreign = Object.assign(new Error('not the driver'), {
    code: 'invalid_input',
  });
  const { financeTransactionService, db } = setup([makeLockSetting(foreign)]);

  const running = financeTransactionService.financeTransaction(db, () =>
    Promise.resolve('never'),
  );

  await expect(running).rejects.toMatchObject({ cause: foreign });
});

test('USG-44 the proof given to a body holds inside it and no longer after it', async () => {
  const { financeTransactionService, db } = setup();

  const result = await financeTransactionService.financeTransaction(
    db,
    (tx, fin) => {
      fin.assertHolds(tx);
      return Promise.resolve(() => {
        fin.assertHolds(tx);
      });
    },
  );

  expect(result.kind).toBe('committed');
  expect('value' in result && result.value).toThrow(
    'outside its financeTransaction',
  );
});
