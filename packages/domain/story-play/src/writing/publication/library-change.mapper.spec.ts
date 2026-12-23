// Specification: which changes of a proposal the story's Library would refuse, said in words the
// Storyteller can act on, all at once (SP-62). Provider- and database-free; the same rules inside
// a whole submission are proved in publication.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { toLibraryChanges } from './library-change.mapper.js';

it('SP-81 a published file revises the document at its path or creates one, and a removal names the version it removes', () => {
  const held = (documentId: string) => ({
    documentId,
    versionId: `${documentId}-v1`,
    digest: 'digest',
  });
  const changes = toLibraryChanges(
    {
      passage: { text: 'The tide went out.' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [
        { file: 'quay.md', path: 'places/quay.md', spoiler: true },
        { file: 'keeper.md', path: 'characters/keeper.md', spoiler: true },
      ],
      remove: ['history/flood.md', 'gone.md'],
      atHand: [],
    },
    new Map([
      ['characters/keeper.md', held('keeper')],
      ['history/flood.md', held('flood')],
    ]),
    new Map([
      ['quay.md', 'Stone.'],
      ['keeper.md', 'Old.'],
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
