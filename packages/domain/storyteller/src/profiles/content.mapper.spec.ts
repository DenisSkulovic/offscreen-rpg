import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toPresentation, toProfileContent } from './content.mapper.js';
import type { RevisionRow } from './profile.types.js';

test('STL-21 a stored revision gives its content and nothing about its provenance', () => {
  const row: RevisionRow = {
    id: 'r',
    profileId: 'p',
    revision: 1,
    name: 'Dry wit',
    description: 'd',
    body: 'Narrate.',
    bodySha256: 'h',
    presentation: { accent: 'red' },
    createdBy: 'alice',
    createdAt: '2026-12-09 10:00:00+00',
  };
  assert.deepEqual(toProfileContent(row, ['s']), {
    name: 'Dry wit',
    description: 'd',
    body: 'Narrate.',
    presentation: { accent: 'red' },
    skillVersionIds: ['s'],
  });
});

test('STL-21 a stored presentation that is not a map of strings is refused', () => {
  assert.throws(() => toPresentation({ accent: 1 }));
  assert.throws(() => toPresentation(null));
});
