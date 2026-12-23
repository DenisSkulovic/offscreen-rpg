import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toListItem, toSelectableItem } from './catalogue.mapper.js';

const shared = {
  id: 'p',
  createdAt: 'at',
  kind: 'custom' as const,
  headRevisionId: 'r',
  headRevision: 3,
  name: 'n',
  description: 'd',
};

test('STL-18 STL-39 a list entry has the head metadata and no instructions', () => {
  const row = {
    ...shared,
    role: 'READER' as const,
    isPublic: true,
    isArchived: false,
  };
  const { createdAt: _, ...item } = row;
  assert.deepEqual(toListItem({ ...row, ...{ body: 'secret' } }), item);
});

test('STL-9 a selectable entry has the head instructions under the profile id', () => {
  const { createdAt: _, id: profileId, ...rest } = shared;
  assert.deepEqual(
    toSelectableItem({
      ...shared,
      builtinKey: null,
      instructions: 'Narrate.',
      presentation: {},
    }),
    {
      profileId,
      ...rest,
      builtinKey: null,
      instructions: 'Narrate.',
      presentation: {},
    },
  );
});
