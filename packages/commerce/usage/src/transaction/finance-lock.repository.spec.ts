import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { FinanceLockRepository } from './finance-lock.repository.js';

test('USG-44 a transaction that cannot read its lock setting is a defect, not a refusal', async () => {
  const { db } = scriptedDatabase([
    { statement: "current_setting('lock_timeout')", answer: [] },
  ]);
  await assert.rejects(
    db.transaction((tx) => new FinanceLockRepository().takeLock(tx)),
    /lock timeout setting was not read/,
  );
});
