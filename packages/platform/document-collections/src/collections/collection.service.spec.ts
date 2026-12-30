import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  alice,
  departure,
  creation,
  CREATION,
  deleted,
  leaving,
  MEMBERSHIP_WRITES,
  ID,
  IDS,
  lifecycle,
  LIFECYCLE_REPEATS,
  LIFECYCLE_WRITES,
  onlyMember,
  OPERATION,
  owned,
  OWNER_WRITES,
  owners,
  recorded,
  REFUSED_CREATIONS,
  REFUSED_INPUTS,
  REPEATED_CREATIONS,
  REPEATED_REVOCATIONS,
  revocation,
  REVOCATION_DIGEST,
  ROLE_CHANGES,
  sharedList,
  stepsOf,
} from '../../test/fixtures/collection-writes.js';
import {
  lockedRoot,
  membership,
  ordinaryRoot,
  receiptRead,
  writtenTables,
} from '../../test/fixtures/statements.js';
import { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import { CollectionRepository } from './collection.repository.js';
import { CollectionService } from './collection.service.js';

function setup(statements: readonly ExpectedStatement[] = []) {
  const collectionService = new CollectionService(
    new CollectionRepository(),
    new CollectionLockRepository(),
    new OperationReceiptRepository(),
  );
  return { collectionService, ...scriptedDatabase(statements) };
}

test('DC-1 creating makes a private ordinary root with edition 0 and the creator as its only owner', async () => {
  const { collectionService, db, queries } = setup(CREATION);

  const created = await collectionService.createCollection(db, alice, creation);

  expect(created).toMatchObject({ kind: 'created', replayed: false });
  expect(writtenTables(queries())).toStrictEqual([
    'document_collection',
    'collection_edition',
    'collection_grant',
  ]);
});

test.each(REFUSED_CREATIONS)(
  'DC-2 creating with $fault that is not allowed is invalid and opens no transaction',
  async ({ input }) => {
    const { collectionService, db, statements } = setup();

    const result = await collectionService.createCollection(db, alice, input);

    expect(result.kind).toBe('invalid_input');
    expect(statements).toStrictEqual([]);
  },
);

test.each(REPEATED_CREATIONS)(
  'DC-30 creating $title under the operation id that created Lore makes nothing new',
  async ({ title, expected }) => {
    const digest = canonicalDigest('create-collection', alice, {
      title: 'Lore',
    });
    const { collectionService, db, queries } = setup([
      { statement: 'insert into "document_collection"', answer: [] },
      {
        statement: 'from "document_collection"',
        values: ['alice', OPERATION],
        answer: [{ id: ID, digest }],
      },
    ]);

    const result = await collectionService.createCollection(db, alice, {
      operationId: OPERATION,
      title,
    });

    expect(result).toStrictEqual(expected);
    expect(writtenTables(queries())).toStrictEqual(['document_collection']);
  },
);

// (not built)
test.todo(
  'DC-161 a creation repeated by its creator, who is no longer a member, is not available',
);

test('DC-30 a creation that conflicts with no stored root fails', async () => {
  const { collectionService, db } = setup([
    { statement: 'insert into "document_collection"', answer: [] },
    { statement: 'from "document_collection"', answer: [] },
  ]);

  const creating = collectionService.createCollection(db, alice, creation);

  await expect(creating).rejects.toThrow('without a stored root');
});

test.each(OWNER_WRITES)(
  'DC-35 DC-73 $operation answers alike for a missing collection, a managed one and a stranger',
  async ({ operation, input }) => {
    const missing = setup([lockedRoot(ID, [])]);
    const managed = setup([ordinaryRoot(ID, { mode: 'managed' })]);
    const stranger = setup([
      ordinaryRoot(ID),
      membership(ID, 'alice', undefined),
    ]);

    const results = await Promise.all(
      [missing, managed, stranger].map(({ collectionService, db }) =>
        collectionService[operation](db, alice, input),
      ),
    );

    expect(results).toStrictEqual([
      { kind: 'not_available' },
      { kind: 'not_available' },
      { kind: 'not_available' },
    ]);
  },
);

test.each(
  OWNER_WRITES.flatMap((write) => [
    { ...write, role: 'editor' },
    { ...write, role: 'reader' },
  ]),
)(
  'DC-5 DC-6 $operation is forbidden for the role $role and changes nothing',
  async ({ operation, input, role }) => {
    const { collectionService, db, queries } = setup([
      ordinaryRoot(ID),
      membership(ID, 'alice', role),
      receiptRead(ID, OPERATION),
    ]);

    const result = await collectionService[operation](db, alice, input);

    expect(result).toStrictEqual({ kind: 'forbidden' });
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test.each(ROLE_CHANGES)(
  'DC-3 DC-72 giving the role $role to an account with the role $current is recorded as $kind',
  async ({ current, role, kind, change }) => {
    const digest = canonicalDigest('set-grant-role', alice, {
      collectionId: ID,
      userId: 'bob',
      role,
    });
    const { collectionService, db } = setup([
      ...owned,
      membership(ID, 'bob', current),
      ...change,
      recorded('set-grant-role', digest, kind),
    ]);

    const result = await collectionService.setRole(db, alice, {
      ...revocation,
      role,
    });

    expect(result).toStrictEqual({ kind, replayed: false });
  },
);

test.each([
  { current: undefined, kind: 'grant-unchanged', change: [] },
  { current: 'reader', kind: 'grant-revoked', change: [deleted] },
  { current: 'owner', kind: 'grant-revoked', change: [owners(2), deleted] },
])(
  'DC-4 DC-72 revoking an account with the role $current is recorded as $kind',
  async ({ current, kind, change }) => {
    const { collectionService, db } = setup([
      ...owned,
      membership(ID, 'bob', current),
      ...change,
      recorded('revoke-grant', REVOCATION_DIGEST, kind),
    ]);

    const result = await collectionService.revokeRole(db, alice, revocation);

    expect(result).toStrictEqual({ kind, replayed: false });
  },
);

test.each(MEMBERSHIP_WRITES)(
  'DC-7 $operation on the only owner is refused and leaves no record',
  async ({ operation, input }) => {
    const { collectionService, db, queries } = setup([
      ...owned,
      membership(ID, 'bob', 'owner'),
      owners(1),
    ]);

    const result = await collectionService[operation](db, alice, input);

    expect(result).toStrictEqual({ kind: 'last_owner' });
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test.each(MEMBERSHIP_WRITES)(
  'DC-9 $operation in a retired collection is refused before the member is read',
  async ({ operation, input }) => {
    const { collectionService, db, queries } = setup([
      ordinaryRoot(ID, { retiredAt: 'then' }),
      membership(ID, 'alice', 'owner'),
      receiptRead(ID, OPERATION),
    ]);

    const result = await collectionService[operation](db, alice, input);

    expect(result).toStrictEqual({ kind: 'retired' });
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test.each(REPEATED_REVOCATIONS)(
  'DC-30 DC-31 a repeated revocation gives its first outcome when $since',
  async ({ root, role }) => {
    const { collectionService, db, queries } = setup([
      ordinaryRoot(ID, root),
      membership(ID, 'alice', role),
      receiptRead(ID, OPERATION, [
        { digest: REVOCATION_DIGEST, resultKind: 'grant-revoked' },
      ]),
    ]);

    const result = await collectionService.revokeRole(db, alice, revocation);

    expect(result).toStrictEqual({ kind: 'grant-revoked', replayed: true });
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test('DC-105 an operation id that was spent on another input conflicts', async () => {
  const { collectionService, db } = setup([
    ordinaryRoot(ID),
    membership(ID, 'alice', 'owner'),
    receiptRead(ID, OPERATION, [
      { digest: 'other', resultKind: 'grant-revoked' },
    ]),
  ]);

  const result = await collectionService.revokeRole(db, alice, revocation);

  expect(result).toStrictEqual({ kind: 'operation_conflict' });
});

test('DC-7 DC-75 a membership write locks the root before it reads anything else', async () => {
  const { collectionService, db, queries } = setup([
    ...owned,
    membership(ID, 'bob', 'owner'),
    owners(1),
  ]);

  await collectionService.revokeRole(db, alice, revocation);

  expect(queries()[0]?.text).toMatch(
    /from "document_collection" .* for update$/,
  );
});

test.each(REFUSED_INPUTS)(
  'DC-3 DC-4 DC-8 $operation refuses $input before it opens a transaction',
  async ({ operation, input }) => {
    const { collectionService, db, statements } = setup();

    const result = await collectionService[operation](db, alice, input);

    expect(result.kind).toBe('invalid_input');
    expect(statements).toStrictEqual([]);
  },
);

test.each(LIFECYCLE_WRITES)(
  'DC-8 DC-72 $operation is recorded under its own action as $kind when the collection was retired at $retiredAt',
  async ({ operation, retiredAt, kind, change, action, digest }) => {
    const { collectionService, db } = setup([
      ordinaryRoot(ID, { retiredAt }),
      membership(ID, 'alice', 'owner'),
      receiptRead(ID, OPERATION),
      ...change,
      recorded(action, digest, kind),
    ]);

    const result = await collectionService[operation](db, alice, lifecycle);

    expect(result).toStrictEqual({ kind, replayed: false });
  },
);

test.each(LIFECYCLE_REPEATS)(
  'DC-30 DC-105 $operation under the id of $record answers $expected.kind',
  async ({ operation, receipt, expected }) => {
    const { collectionService, db, queries } = setup([
      ordinaryRoot(ID, { retiredAt: 'then' }),
      membership(ID, 'alice', 'owner'),
      receiptRead(ID, OPERATION, [receipt]),
    ]);

    const result = await collectionService[operation](db, alice, lifecycle);

    expect(result).toStrictEqual(expected);
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test.each([
  { found: 'still shared', stillShared: true, left: 2 },
  { found: 'only theirs', stillShared: false, left: 0 },
])(
  'DC-168 each collection found $found under its own root lock, in a transaction of its own, counts $left as left',
  async ({ stillShared, left }) => {
    const { collectionService, db, statements } = setup([
      sharedList(IDS.slice(0, 2)),
      ...leaving(IDS.slice(0, 2), stillShared),
      onlyMember(3),
    ]);

    const result = await collectionService.leaveSharedCollections(
      db,
      departure,
    );

    expect(result).toStrictEqual({
      left,
      more: false,
      onlyMemberOf: 3,
    });
    expect(stepsOf(statements)).toStrictEqual([
      'list',
      ...['begin', 'lock', 'delete', 'commit'],
      ...['begin', 'lock', 'delete', 'commit'],
      'count',
    ]);
  },
);

test('DC-168 one call takes the account out of at most 100 collections and says that more are left', async () => {
  const { collectionService, db } = setup([
    sharedList(IDS),
    ...leaving(IDS.slice(0, 100), true),
    onlyMember(0),
  ]);

  const result = await collectionService.leaveSharedCollections(db, departure);

  expect(result).toMatchObject({ left: 100, more: true });
});

test.todo(
  'DC-10 an Owner makes the current edition public, a stale one conflicts, and withdrawal ends it',
);

test.todo(
  'DC-12 withdrawing public reading refuses later public reads, adoptions and copies',
);

test.todo(
  'DC-13 a reader copies an exact edition into a new private collection of their own',
);

test.todo(
  'DC-14 a copy carries no history, members or visibility, and its source record grants nothing',
);

test.todo(
  'DC-15 a copy of a missing, private, retired or managed source creates nothing',
);

test.todo('DC-93 a copy of an edition over 5,000 documents is refused');

test.todo('DC-126 a copy commits whole or not at all');
