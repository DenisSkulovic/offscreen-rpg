import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { BuiltinReleaseRepository } from './builtin-release.repository.js';

test('STL-23 the highest sequence of a profile without a release is zero', async () => {
  const { db } = scriptedDatabase([
    { statement: 'coalesce(max(', values: ['p'] },
  ]);
  assert.equal(
    await db.transaction((tx) =>
      new BuiltinReleaseRepository().findHighestSequence(tx, 'p'),
    ),
    0,
  );
});
