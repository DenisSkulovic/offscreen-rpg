import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { ordinaryRoot } from '../../test/fixtures/statements.js';
import type { ErasureResult } from '../erasure/collection-erasure.service.js';
import { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { CollectionRepository } from './collection.repository.js';
import { OwnCollectionErasureService } from './own-collection-erasure.service.js';

const account = { userId: 'bob' };

const IDS = Array.from(
  { length: 100 },
  (_, index) =>
    `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
);

const TWO = IDS.slice(0, 2);

function listed(ids: readonly string[], limit = 100): ExpectedStatement {
  return {
    statement: 'ORDER BY collection_id',
    values: ['bob', limit],
    answer: ids.map((collectionId) => ({ collectionId })),
    times: 1,
  };
}

/** Each collection locked, then asked whether it is still Bob's alone. */
function asked(ids: readonly string[], own = true): ExpectedStatement[] {
  return ids.flatMap((id) => [
    ordinaryRoot(id),
    {
      statement:
        'SELECT collection_id FROM collection_grant WHERE collection_id',
      values: [id, 'bob'],
      answer: own ? [{ collection_id: id }] : [],
    },
  ]);
}

function setup(
  statements: readonly ExpectedStatement[],
  outcomes: Partial<Record<string, ErasureResult['kind']>> = {},
) {
  const erased: string[] = [];
  const service = new OwnCollectionErasureService(
    new CollectionRepository(),
    new CollectionLockRepository(),
    {
      eraseCollection(_tx, collectionId) {
        erased.push(collectionId);
        return Promise.resolve({ kind: outcomes[collectionId] ?? 'erased' });
      },
    },
  );
  return { service, erased, ...scriptedDatabase(statements) };
}

function transactions(statements: readonly { readonly text: string }[]) {
  return statements.filter(({ text }) => /^(begin|commit)/i.test(text)).length;
}

test('DC-192 DC-193 each collection is asked about under its root lock, in a transaction of its own, and erased', async () => {
  const { service, erased, db, statements } = setup([
    listed(TWO),
    ...asked(TWO),
    listed([], 1),
  ]);

  const result = await service.eraseOwnCollections(db, account);

  expect(result).toStrictEqual({ kind: 'erased', erased: 2, more: false });
  expect(erased).toStrictEqual(TWO);
  expect(transactions(statements)).toBe(4);
});

test('DC-193 a collection that under its lock is no longer the account’s alone is not erased', async () => {
  const { service, erased, db } = setup([
    listed(TWO),
    ...asked(TWO, false),
    listed([], 1),
  ]);

  const result = await service.eraseOwnCollections(db, account);

  expect(result).toStrictEqual({ kind: 'erased', erased: 0, more: false });
  expect(erased).toStrictEqual([]);
});

test('DC-194 a call that erased 100 says that more remain', async () => {
  const { service, db } = setup([
    listed(IDS),
    ...asked(IDS),
    listed(['00000000-0000-4000-8000-000000000101'], 1),
  ]);

  const result = await service.eraseOwnCollections(db, account);

  expect(result).toStrictEqual({ kind: 'erased', erased: 100, more: true });
});

test.each([
  { named: 1, held: 1 },
  { named: 500, held: 100 },
])(
  'DC-194 a call for which the consumer names $named looks for $held',
  async ({ named, held }) => {
    const { service, db } = setup([listed([], held), listed([], 1)]);

    const result = await service.eraseOwnCollections(db, account, named);

    expect(result).toStrictEqual({ kind: 'erased', erased: 0, more: false });
  },
);

test.each([0, -1, Number.NaN])(
  'DC-194 a call for which the consumer names %d erases nothing and says that more remain',
  async (named) => {
    const { service, erased, db } = setup([
      listed([], 0),
      listed(IDS.slice(0, 1), 1),
    ]);

    const result = await service.eraseOwnCollections(db, account, named);

    expect(result).toStrictEqual({ kind: 'erased', erased: 0, more: true });
    expect(erased).toStrictEqual([]);
  },
);

test('DC-195 a collection in use ends the call there', async () => {
  const [, second = ''] = TWO;
  const { service, erased, db } = setup(
    [listed(IDS.slice(0, 3)), ...asked(TWO)],
    { [second]: 'in_use' },
  );

  const result = await service.eraseOwnCollections(db, account);

  expect(result).toStrictEqual({ kind: 'in_use', erased: 1 });
  expect(erased).toStrictEqual(TWO);
});
