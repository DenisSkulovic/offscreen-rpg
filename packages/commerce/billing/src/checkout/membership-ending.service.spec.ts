import { expect, test } from 'vitest';
import { billing, lock, USER } from '../../test/fixtures/facts.js';
import { MembershipEndingService } from './membership-ending.service.js';

function setup() {
  const { db, statements, records } = billing([
    lock,
    {
      statement:
        /^insert into "billing_membership_ending".*on conflict do nothing$/,
    },
  ]);
  const membershipEndingService = new MembershipEndingService(records);
  return { membershipEndingService, db, statements };
}

test("BIL-205 BIL-206 BIL-207 an order is stored in the caller's transaction, after the account lock, unless one stands", async () => {
  const { membershipEndingService, db, statements } = setup();

  await db.transaction(async (tx) => {
    await membershipEndingService.endMembership(tx, USER);
  });

  expect(statements.map(({ text }) => text.trim())).toStrictEqual([
    'begin',
    expect.stringContaining('pg_advisory_xact_lock'),
    expect.stringMatching(/^insert into "billing_membership_ending"/),
    'commit',
  ]);
  expect(statements[1]?.values).toStrictEqual([`billing:${USER}`]);
});

test.todo(
  'BIL-212 the reconcile command carries each unfinished order out until nothing is charged by itself',
);
