import assert from 'node:assert/strict';
import { test } from 'vitest';
import { chooseErased, isStillUsed } from './erasure.rules.js';

const refusal = (code: string, table?: string) =>
  Object.assign(new Error('query failed'), {
    cause: Object.assign(new Error('refused'), {
      code,
      table,
      severity: 'ERROR',
    }),
  });

test('STL-103 only the key of the table that holds what a story uses says that it uses a revision', () => {
  assert.deepEqual(
    [
      refusal('23001', 'story_configuration'),
      refusal('23503', 'story_configuration'),
      refusal('23001', 'storyteller_builtin_release'),
      refusal('23503', 'storyteller_profile_receipt'),
      refusal('23503', 'a_table_of_later'),
      refusal('42501', 'story_configuration'),
      refusal('23503'),
      new Error('lost connection'),
    ].map(isStillUsed),
    [true, true, false, false, false, false, false, false],
  );
});

test('STL-81 all revisions go, but the current one of a public profile that is not archived', () => {
  const ids = ['third', 'second', 'first'];
  assert.deepEqual(
    [
      [false, false],
      [true, false],
      [true, true],
      [false, true],
    ].map(([isPublic, isArchived]) =>
      chooseErased(
        { isPublic: isPublic === true, isArchived: isArchived === true },
        ids,
      ),
    ),
    [ids, ['second', 'first'], ids, ids],
  );
});
