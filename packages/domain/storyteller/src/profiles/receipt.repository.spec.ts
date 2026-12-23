import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, profileId } from '../../test/fixtures/scripted-profiles.js';
import { ReceiptRepository } from './receipt.repository.js';

const receipts = new ReceiptRepository();
const key = { actorId: 'alice', action: 'create', requestKey: 'k' };

test('STL-36 an unscoped receipt is found only among unscoped ones', async () => {
  const { db } = scriptedDatabase([
    {
      statement: '"storyteller_profile_receipt"."profile_id" is null',
      values: ['alice', 'create', 'k'],
    },
  ]);
  assert.equal(
    await db.transaction((tx) =>
      receipts.find(tx, { ...key, profileId: null }),
    ),
    undefined,
  );
});

test('STL-36 a receipt another writer holds is reported as not stored', async () => {
  for (const [rows, expected] of [
    [[], false],
    [[{ id: id(9) }], true],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: 'on conflict do nothing returning',
        values: ['alice', 'create', 'k', 'digest', profileId, id(2)],
        answer: rows,
      },
    ]);
    assert.equal(
      await db.transaction((tx) =>
        receipts.insert(tx, { ...key, profileId: null }, 'digest', {
          profileId,
          revisionId: id(2),
        }),
      ),
      expected,
    );
  }
});
