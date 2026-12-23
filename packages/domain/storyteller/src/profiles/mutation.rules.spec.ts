import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decideExpectedHead,
  decideReplay,
  decideRollback,
  dropsOwner,
} from './mutation.rules.js';
import type { ReceiptRow, RevisionRow } from './profile.types.js';
import { Rollback } from './rollback.errors.js';

const receipt: ReceiptRow = {
  id: 'x',
  actorId: 'alice',
  profileId: null,
  action: 'create',
  requestKey: 'k',
  requestDigest: 'digest',
  resultProfileId: 'p',
  resultRevisionId: 'r',
  createdAt: '',
};

test('STL-36 a stored receipt answers the same request and conflicts with any other', () => {
  assert.deepEqual(decideReplay(receipt, 'digest'), {
    status: 'applied',
    profileId: 'p',
    revisionId: 'r',
    replayed: true,
  });
  assert.deepEqual(decideReplay(receipt, 'other'), {
    status: 'operation-conflict',
  });
});

test('STL-11 STL-34 only the current head is the expected head', () => {
  const head: RevisionRow = {
    id: 'h',
    profileId: 'p',
    revision: 2,
    name: 'n',
    description: '',
    body: 'b',
    bodySha256: '',
    presentation: {},
    createdBy: 'alice',
    createdAt: '',
  };
  assert.deepEqual(decideExpectedHead(head, 'h'), { status: 'current', head });
  assert.deepEqual(decideExpectedHead(head, 'old'), {
    status: 'stale-revision',
    headRevisionId: 'h',
  });
  assert.deepEqual(decideExpectedHead(undefined, 'h'), {
    status: 'not-available',
  });
});

test('STL-38 only taking ownership from a current owner drops an owner', () => {
  assert.ok(dropsOwner('OWNER', 'EDITOR'));
  assert.ok(dropsOwner('OWNER', 'READER'));
  assert.ok(dropsOwner('OWNER', null));
  assert.ok(!dropsOwner('OWNER', 'OWNER'));
  assert.ok(!dropsOwner('EDITOR', null));
  assert.ok(!dropsOwner(null, 'READER'));
});

test('STL-36 a rollback is its business outcome; any other error stays thrown', () => {
  assert.deepEqual(
    decideRollback(new Rollback({ status: 'operation-conflict' })),
    { status: 'operation-conflict' },
  );
  const failure = new Error('lost');
  assert.throws(
    () => decideRollback(failure),
    (error) => error === failure,
  );
});
