import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toRevisionView } from './revision-view.mapper.js';

test('STL-13 STL-40 a revision view carries no provenance, digest or profile id', () => {
  assert.deepEqual(
    toRevisionView(
      {
        id: 'r',
        profileId: 'p',
        revision: 2,
        name: 'n',
        description: 'd',
        body: 'b',
        bodySha256: 'h',
        presentation: { accent: 'red' },
        createdBy: 'alice',
        createdAt: 'at',
      },
      ['s'],
    ),
    {
      id: 'r',
      revision: 2,
      name: 'n',
      description: 'd',
      body: 'b',
      presentation: { accent: 'red' },
      skillVersionIds: ['s'],
      createdAt: 'at',
    },
  );
});
