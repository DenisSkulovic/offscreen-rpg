import assert from 'node:assert/strict';
import { test } from 'node:test';
import { skillTreeSchema } from './skill-tree.schema.js';

test('STL-44 a stored tree that does not have the published shape is refused as it is read', () => {
  const entry = { blobHash: 'h', size: 1 };
  const full = { ...entry, mimeType: 'text/markdown', encoding: 'utf-8' };
  assert.deepEqual(skillTreeSchema.parse({ entries: { a: full } }), {
    entries: { a: full },
  });
  for (const bad of [
    {},
    { entries: { a: { size: 1 } } },
    { entries: { a: { blobHash: 'h', size: '1' } } },
    { entries: { a: { ...entry, encoding: 'hex' } } },
  ]) {
    assert.ok(!skillTreeSchema.safeParse(bad).success, JSON.stringify(bad));
  }
});
