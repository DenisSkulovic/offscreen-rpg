import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'node:test';
import { loadBuiltinContent } from '../fixtures/builtin-content.js';

// build/test/integration -> repository root.
const CONTENT = resolve(__dirname, '../../../../../../content/storyteller');

// STL-4: the checked-in built-in release tree is internally true. Regenerate a
// stale value from the actual figure in the failure message.
test('STL-4 every checked-in profile manifest matches its profile body', async () => {
  const profiles = await loadBuiltinContent();
  assert.ok(profiles.length > 0);
  for (const { manifest, body } of profiles) {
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
  }
});

test('STL-8 no checked-in built-in Storyteller carries a skill', async () => {
  for (const { manifest } of await loadBuiltinContent()) {
    assert.deepEqual(manifest.skills, [], manifest.key);
  }
  assert.equal(existsSync(resolve(CONTENT, 'skills')), false);
});

test(
  'STL-8 a built-in Storyteller carries the writing skills participants can see',
  { todo: true },
);
