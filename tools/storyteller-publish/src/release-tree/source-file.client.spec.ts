import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { editFiles } from '@offscreen/config/edited-files';
import { contentRoot } from '../../test/fixtures/content.js';
import { SourceFileClient } from './source-file.client.js';

const files = new SourceFileClient();

test('PUB-3 a file is read up to its bound, and an empty or a larger one is refused', async (t) => {
  const folder = join(contentRoot, 'profiles/novelist');
  editFiles(t, folder, { 'PROFILE.md': 'abcd', 'profile.json': '' });
  assert.equal(
    (await files.readBoundedBytes(folder, 'PROFILE.md', 4)).toString(),
    'abcd',
  );
  await assert.rejects(files.readBoundedBytes(folder, 'PROFILE.md', 3), {
    code: 'file-too-large',
  });
  await assert.rejects(files.readBoundedBytes(folder, 'profile.json', 4), {
    code: 'empty-file',
  });
});
