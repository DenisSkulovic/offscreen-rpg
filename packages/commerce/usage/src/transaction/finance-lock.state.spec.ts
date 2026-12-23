import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { FinanceLock } from './finance-lock.state.js';

const OUTSIDE = /outside its financeTransaction/;

test('USG-44 the proof holds for its own transaction only, and no longer once closed', async () => {
  await scriptedDatabase().db.transaction(async (tx) => {
    const fin = FinanceLock.open(tx);
    assert.doesNotThrow(() => {
      fin.assertHolds(tx);
    });
    await scriptedDatabase().db.transaction((other) => {
      assert.throws(() => {
        fin.assertHolds(other);
      }, OUTSIDE);
      return Promise.resolve();
    });
    FinanceLock.close(fin);
    assert.throws(() => {
      fin.assertHolds(tx);
    }, OUTSIDE);
  });
});
