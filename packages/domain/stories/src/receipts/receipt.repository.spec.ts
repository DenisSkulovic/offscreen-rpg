import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { alice, storyId } from '../../test/fixtures/scripted.js';
import { ReceiptRepository } from './receipt.repository.js';

test('STY-29 STY-32 a receipt is written unless its actor, action and key are taken, never overwritten', async () => {
  for (const [rows, written] of [
    [[{ key: 'k' }], true],
    [[], false],
  ] as const) {
    const { db, statements } = scriptedDatabase([
      {
        statement: 'insert into "story_receipt"',
        values: ['alice', 'k', 'create-story', 'i', 'd', storyId, 1],
        answer: rows,
      },
    ]);
    const inserted = await db.transaction((tx) =>
      new ReceiptRepository().insert(tx, alice, {
        key: 'k',
        action: 'create-story',
        request: { intent: 'i', digest: 'd' },
        storyId,
        configurationRevision: 1,
      }),
    );
    assert.equal(inserted, written);
    assert.match(statements[1]?.text ?? '', /on conflict do nothing/);
  }
});
