import type { ExpectedStatement } from '@offscreen/db/testing';
import { canonicalDigest } from '../../src/operations/operation-digest.rules.js';
import { membership, ordinaryRoot, receiptRead } from './statements.js';

export const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
export const OPERATION = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
export const alice = { userId: 'alice' };
export const creation = { operationId: OPERATION, title: 'Lore' };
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
