// Specification: which Library a call reads and where a version is placed (SP-55, SP-307).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { chooseLibrary, placeVersions } from './library.rules.js';

const scope = {
  own: { collectionId: 'own', edition: 3 },
  references: [{ collectionId: 'ref', edition: 1, alias: 'Lore' }],
};

it('SP-55 a call reads the story’s own Library unless it names a reference by id or alias', () => {
  assert.equal(chooseLibrary(scope), scope.own);
  assert.equal(chooseLibrary(scope, 'own'), scope.own);
  assert.equal(chooseLibrary(scope, 'Lore'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'ref'), scope.references[0]);
  assert.equal(chooseLibrary(scope, 'nowhere'), undefined);
});

it('SP-307 a version is placed at the first passage published with it, or at 0', () => {
  assert.deepEqual(
    placeVersions(
      [
        { versionId: 'a', fromEdition: 1 },
        { versionId: 'b', fromEdition: 5 },
      ],
      [
        { number: 1, edition: null },
        { number: 2, edition: 1 },
      ],
    ),
    [
      { versionId: 'a', passage: 2 },
      { versionId: 'b', passage: 0 },
    ],
  );
});
