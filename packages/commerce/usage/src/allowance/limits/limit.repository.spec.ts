import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { LIMIT_ACCOUNT as ACCOUNT } from '../../../test/fixtures/limit-row.js';
import { LimitRepository } from './limit.repository.js';

test('USG-36 without an account only the platform’s limits are asked for', async () => {
  const asked = async (accountId: string | null) => {
    const { db, statements } = scriptedDatabase([
      { statement: 'from "usage_limit"', values: ['live'] },
    ]);
    await new LimitRepository().readActiveLimits(db, 'live', accountId);
    const [statement] = statements;
    assert.ok(statement);
    return {
      platform: statement.text.includes('"account_id" is null'),
      values: statement.values,
    };
  };
  assert.deepEqual(await asked(null), { platform: true, values: ['live'] });
  assert.deepEqual(await asked(ACCOUNT), {
    platform: true,
    values: ['live', ACCOUNT],
  });
});
