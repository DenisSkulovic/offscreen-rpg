import { expect, test } from 'vitest';

import { isStillReferredTo } from './erasure.rules.js';

function makeRefusal(code: string, table: string): Error {
  return new Error('Failed query', {
    cause: Object.assign(new Error('violates'), {
      code,
      severity: 'ERROR',
      table,
    }),
  });
}

test.each([
  { code: '23503', table: 'consumer_reference', held: true },
  { code: '23001', table: 'consumer_reference', held: true },
  { code: '23001', table: 'collection_document_version', held: false },
  { code: '23505', table: 'consumer_reference', held: false },
])(
  'DC-182 SQLSTATE $code of a key on $table means that another package holds the collection: $held',
  ({ code, table, held }) => {
    const refused = isStillReferredTo(makeRefusal(code, table));

    expect(refused).toBe(held);
  },
);

test('DC-182 a failure that is not of the database is no reference', () => {
  const refused = isStillReferredTo(new Error('lost'));

  expect(refused).toBe(false);
});
