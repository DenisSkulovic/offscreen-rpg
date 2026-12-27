// Specification: the edition changes plain Library changes make against the live documents (SP-81).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { toEditionChanges } from './library-change.mapper.js';

it('SP-81 a published file revises the document at its path or creates one, and a removal names the version it removes', () => {
  const held = (documentId: string) => ({
    documentId,
    versionId: `${documentId}-v1`,
    digest: 'digest',
  });
  const changes = toEditionChanges(
    {
      publish: [
        { path: 'places/quay.md', text: 'Stone.', spoiler: true },
        { path: 'characters/keeper.md', text: 'Old.', spoiler: true },
      ],
      remove: ['history/flood.md', 'gone.md'],
    },
    new Map([
      ['characters/keeper.md', held('keeper')],
      ['history/flood.md', held('flood')],
    ]),
  );
  assert.deepEqual(changes, [
    {
      kind: 'create',
      path: 'places/quay.md',
      title: 'quay.md',
      mediaType: 'text/plain; charset=utf-8',
      body: 'Stone.',
    },
    {
      kind: 'update',
      documentId: 'keeper',
      expectedVersionId: 'keeper-v1',
      path: 'characters/keeper.md',
      body: 'Old.',
    },
    { kind: 'remove', documentId: 'flood', expectedVersionId: 'flood-v1' },
  ]);
});
