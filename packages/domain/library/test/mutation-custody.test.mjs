// LIB-E1-R03 T01. Source-structure proofs only: no recording store here can
// execute the workbench SQL, so runtime create -> replay -> discard -> replay
// -> superseded, the partial-unique reserved-version index, and the single
// fence advance are NOT proven here and are deferred to native/DB proof.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '../src/server');
const service = readFileSync(join(DIR, 'service.ts'), 'utf8');
const workbench = readFileSync(join(DIR, 'workbench/reservation.ts'), 'utf8');

describe('LIB-E1-R03 T01 mutation custody (source-level)', () => {
  it('public mutate dispatches only on disposition pending', () => {
    assert.match(service, /reserved\.disposition !== 'pending'\) \{\s*return reserved;/);
    assert.doesNotMatch(service, /!\('disposition' in reserved\)/);
  });

  it('discard binds the exact target and reserves no new version identity', () => {
    const start = workbench.indexOf("status: 'discarded',");
    const block = workbench.slice(workbench.lastIndexOf('const discardValues = {', start), start);
    assert.match(block, /reservedArtifactId: request\.mutation\.artifact\.artifactId/);
    assert.match(block, /reservedDocumentId: null/);
    assert.match(block, /reservedArtifactVersionId: null/);
    assert.match(block, /baseArtifactVersionId: request\.mutation\.artifact\.versionId/);
    assert.doesNotMatch(block, /reserved\.versionId/);
  });

  it('discard deletes only the exact active pointer and advances the fence once', () => {
    const start = workbench.indexOf('if (input.discardOnly) {');
    const end = workbench.indexOf("disposition: 'discarded',", start);
    const body = workbench.slice(start, end);
    assert.match(body, /eq\(libraryActiveArtifact\.versionId, request\.mutation\.artifact\.versionId\)/);
    assert.equal(body.match(/fence: newFence/g).length, 1);
    assert.equal(body.match(/stageRow\.fence \+ 1/g).length, 1);
  });
});
