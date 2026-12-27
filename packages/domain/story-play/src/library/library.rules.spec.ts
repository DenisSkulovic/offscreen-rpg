// Specification: where a version of a document is placed (SP-307).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { placeVersions } from './library.rules.js';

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
