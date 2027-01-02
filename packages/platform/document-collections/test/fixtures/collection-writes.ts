import type { ExpectedStatement, Statement } from '@offscreen/db/testing';
import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { membership, ordinaryRoot, receiptRead } from './statements.js';

export const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
export const OPERATION = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
export const alice = { userId: 'alice' };
export const creation = { operationId: OPERATION, title: 'Notes' };
export const lifecycle = { collectionId: ID, operationId: OPERATION };
export const revocation = { ...lifecycle, userId: 'bob' };
export const REVOCATION_DIGEST = canonicalDigest('revoke-grant', alice, {
  collectionId: ID,
  userId: 'bob',
});

/** Every write that only an Owner may make, with a valid input. */
export const OWNER_WRITES = [
  { operation: 'setRole', input: { ...revocation, role: 'owner' } },
  { operation: 'revokeRole', input: revocation },
  { operation: 'retireCollection', input: lifecycle },
  { operation: 'restoreCollection', input: lifecycle },
] as const;

/** What an Owner's write reads before it changes anything. */
export const owned = [
  ordinaryRoot(ID),
  membership(ID, 'alice', 'owner'),
  receiptRead(ID, OPERATION),
];

export function owners(count: number): ExpectedStatement {
  return {
    statement: 'select count(*) from "collection_grant"',
    values: [ID, 'owner'],
    answer: [{ owners: count }],
  };
}

/** The record that a write leaves of itself. */
export function recorded(...values: readonly unknown[]): ExpectedStatement {
  return {
    statement: 'insert into "collection_operation"',
    values: [ID, OPERATION, 'alice', ...values],
    times: 1,
  };
}

/** The three changes of Bob's membership row. */
export const added: ExpectedStatement = {
  statement: 'insert into "collection_grant"',
  values: [ID, 'bob'],
};
export const updated: ExpectedStatement = {
  statement: 'update "collection_grant"',
  values: ['editor', ID, 'bob'],
};
export const deleted: ExpectedStatement = {
  statement: 'delete from "collection_grant"',
  values: [ID, 'bob'],
};

/** The two changes of a collection's lifecycle. */
const retired: ExpectedStatement = {
  statement: /set "retired_at" = now\(\)/,
  values: [ID],
  times: 1,
};
const restored: ExpectedStatement = {
  statement: /set "retired_at" = \$1/,
  values: [null, ID],
  times: 1,
};

const RETIREMENT = {
  action: 'retire-collection',
  digest: canonicalDigest('retire-collection', alice, { collectionId: ID }),
};
const RESTORATION = {
  action: 'restore-collection',
  digest: canonicalDigest('restore-collection', alice, { collectionId: ID }),
};

/** Both lifecycle writes on a collection in each state, and what each records. */
export const LIFECYCLE_WRITES = [
  {
    operation: 'retireCollection',
    retiredAt: null,
    kind: 'collection-retired',
    change: [retired],
    ...RETIREMENT,
  },
  {
    operation: 'retireCollection',
    retiredAt: 'then',
    kind: 'unchanged',
    change: [],
    ...RETIREMENT,
  },
  {
    operation: 'restoreCollection',
    retiredAt: 'then',
    kind: 'collection-restored',
    change: [restored],
    ...RESTORATION,
  },
  {
    operation: 'restoreCollection',
    retiredAt: null,
    kind: 'unchanged',
    change: [],
    ...RESTORATION,
  },
] as const;

const retirementReceipt = {
  digest: RETIREMENT.digest,
  resultKind: 'collection-retired',
};

/** Both lifecycle writes under an operation id that a retirement has used. */
export const LIFECYCLE_REPEATS = [
  {
    operation: 'retireCollection',
    record: 'the same retirement',
    receipt: retirementReceipt,
    expected: { kind: 'collection-retired', replayed: true },
  },
  {
    operation: 'restoreCollection',
    record: 'a retirement',
    receipt: retirementReceipt,
    expected: { kind: 'operation_conflict' },
  },
] as const;

/** What giving Bob each role, after each one he may hold, records and changes. */
export const ROLE_CHANGES = [
  { current: undefined, role: 'reader', kind: 'grant-added', change: [added] },
  { current: 'reader', role: 'reader', kind: 'grant-unchanged', change: [] },
  {
    current: 'reader',
    role: 'editor',
    kind: 'grant-role-changed',
    change: [updated],
  },
  {
    current: 'owner',
    role: 'editor',
    kind: 'grant-role-changed',
    change: [owners(2), updated],
  },
];

/** Inputs that no Owner's write accepts. */
export const REFUSED_INPUTS = [
  { operation: 'setRole', input: { ...revocation, role: 'admin' } },
  { operation: 'setRole', input: { ...revocation, role: '' } },
  { operation: 'revokeRole', input: { ...revocation, role: 'owner' } },
  { operation: 'revokeRole', input: { ...revocation, collectionId: 'nope' } },
  { operation: 'revokeRole', input: { ...revocation, userId: '' } },
  { operation: 'retireCollection', input: {} },
  { operation: 'restoreCollection', input: {} },
] as const;

/** Bob, whose account is deleted. */
export const departure = { userId: 'bob' };

/** 101 collections, one more than a call leaves. */
export const IDS = Array.from(
  { length: 101 },
  (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
);

/** The collections of Bob's that others also use. */
export function sharedList(ids: readonly string[]): ExpectedStatement {
  return {
    statement: 'ORDER BY collection_id',
    values: ['bob', 100],
    answer: ids.map((collectionId) => ({ collectionId })),
    times: 1,
  };
}

/** The first shared membership that is still there after a call has left. */
export function sharedStill(ids: readonly string[]): ExpectedStatement {
  return {
    statement: 'ORDER BY collection_id',
    values: ['bob', 1],
    answer: ids.slice(0, 1).map((collectionId) => ({ collectionId })),
    times: 1,
  };
}

/** Each collection locked, then Bob's membership deleted if it is still shared. */
export function leaving(
  ids: readonly string[],
  stillShared: boolean,
): ExpectedStatement[] {
  return ids.flatMap((id) => [
    ordinaryRoot(id),
    {
      statement: 'DELETE FROM collection_grant',
      values: [id, 'bob'],
      answer: stillShared ? [{ userId: 'bob' }] : [],
      times: 1,
    },
  ]);
}

/** How many collections are Bob's alone. */
export function onlyMember(memberships: number): ExpectedStatement {
  return { statement: 'count(*)', values: ['bob'], answer: [{ memberships }] };
}

/** What a departure asked, one word each. */
export function stepsOf(statements: readonly Statement[]): string[] {
  const steps = [
    ['ORDER BY collection_id', 'list'],
    ['count(*)', 'count'],
    ['for update', 'lock'],
    ['DELETE FROM', 'delete'],
  ] as const;
  return statements.map(
    ({ text }) =>
      steps.find(([part]) => text.replace(/\s+/g, ' ').includes(part))?.[1] ??
      text.split(' ', 1).join('').toLowerCase(),
  );
}

/** What a first creation writes: the root, edition 0 and the creator's grant. */
export const CREATION: ExpectedStatement[] = [
  {
    statement: 'insert into "document_collection"',
    values: ['alice', OPERATION, 'ordinary'],
    answer: [{ id: 'claimed' }],
  },
  { statement: 'insert into "collection_edition"', values: [0, 'Notes'] },
  { statement: 'insert into "collection_grant"', values: ['alice', 'owner'] },
];

/** Creations that are not allowed, and what is wrong with each. */
export const REFUSED_CREATIONS = [
  { fault: 'an empty title', input: { ...creation, title: '' } },
  { fault: 'a long title', input: { ...creation, title: 'a'.repeat(201) } },
  { fault: 'NUL in the title', input: { ...creation, title: 'a\0b' } },
  { fault: 'an operation id', input: { ...creation, operationId: 'one' } },
];

/** A creation under the id that created Notes, with the same title and another. */
export const REPEATED_CREATIONS = [
  {
    title: 'Notes',
    expected: { kind: 'created', collectionId: ID, replayed: true },
  },
  { title: 'Other', expected: { kind: 'operation_conflict' } },
];

/** What may have changed between a revocation and its repeat. */
export const REPEATED_REVOCATIONS = [
  { since: 'nothing changed', root: {}, role: 'owner' },
  { since: 'the actor was demoted', root: {}, role: 'reader' },
  { since: 'it was retired', root: { retiredAt: 'then' }, role: 'owner' },
];

/** Both writes that can take Bob's role from him. */
export const MEMBERSHIP_WRITES = [
  { operation: 'setRole', input: { ...revocation, role: 'reader' } },
  { operation: 'revokeRole', input: revocation },
] as const;

/** Revocations by the role the account has, and what each does. */
export const REVOCATIONS = [
  { current: undefined, kind: 'grant-unchanged', change: [] },
  { current: 'reader', kind: 'grant-revoked', change: [deleted] },
  { current: 'owner', kind: 'grant-revoked', change: [owners(2), deleted] },
];

/** A collection under its lock, still shared or not, and how many are then left. */
export const FOUND_AT_LEAVING = [
  { found: 'still shared', stillShared: true, left: 2 },
  { found: 'only theirs', stillShared: false, left: 0 },
];

/** How many a call listed, and the shared memberships that remain after it. */
export const LEFT_WITH_MORE = [
  { listed: 100, remaining: IDS.slice(100) },
  { listed: 1, remaining: IDS.slice(1) },
];

/** Every Owner write, asked by each role that may not. */
export const NON_OWNER_WRITES = OWNER_WRITES.flatMap((write) => [
  { ...write, role: 'editor' },
  { ...write, role: 'reader' },
]);
