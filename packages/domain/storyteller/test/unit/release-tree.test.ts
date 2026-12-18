import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { loadBuiltinContent } from '../fixtures/builtin-content.js';

// STL-4: the checked-in built-in release tree is internally true. Regenerate a
// stale value from the actual figure in the failure message.
test('STL-4 every checked-in profile manifest matches its profile body and skill trees', async () => {
  const profiles = await loadBuiltinContent();
  assert.ok(profiles.length > 0);
  for (const { manifest, body, skills } of profiles) {
    const bytes = Buffer.from(body, 'utf8');
    assert.equal(
      bytes.length,
      manifest.profileByteLength,
      `${manifest.key} profileByteLength`,
    );
    assert.equal(
      createHash('sha256').update(bytes).digest('hex'),
      manifest.profileBodySha256,
      `${manifest.key} profileBodySha256`,
    );
    assert.deepEqual(
      skills.map(({ name, digest }) => ({ name, treeDigest: digest })),
      manifest.skills.map(({ name, treeDigest }) => ({ name, treeDigest })),
      `${manifest.key} skill tree digests`,
    );
  }
});
