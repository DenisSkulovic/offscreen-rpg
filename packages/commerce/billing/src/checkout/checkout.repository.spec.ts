import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { CheckoutRepository } from './checkout.repository.js';

function setup() {
  const { db, statements } = scriptedDatabase([
    { statement: /^update "billing_operation" set/ },
  ]);
  return { checkoutRepository: new CheckoutRepository(), db, statements };
}

// What the repository decides itself; its queries are proven on PostgreSQL.
test.each([
  {
    state: 'pending',
    errorCode: 'api_error',
    set: 'set "error_code" = $1, "updated_at" = now()',
    values: ['api_error', 'op_1', 'pending'],
  },
  {
    state: 'failed',
    errorCode: 'card_declined',
    set: 'set "state" = $1, "error_code" = $2, "updated_at" = now()',
    values: ['failed', 'card_declined', 'op_1', 'pending'],
  },
  {
    state: 'abandoned',
    errorCode: null,
    set: 'set "state" = $1, "updated_at" = now()',
    values: ['abandoned', 'op_1', 'pending'],
  },
] as const)(
  'BIL-8 BIL-62 BIL-66 BIL-171 a failure that leaves the operation $state changes only a pending one, and writes its state only when it moves',
  async ({ state, errorCode, set, values }) => {
    const { checkoutRepository, db, statements } = setup();

    await checkoutRepository.recordFailure(db, 'op_1', { state, errorCode });

    expect(statements).toHaveLength(1);
    expect(statements[0]?.text).toContain(set);
    expect(statements[0]?.values).toStrictEqual(values);
  },
);
