import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'vitest';
import { packageRoot } from '../../test/fixtures/content.js';
import { SourceFileClient } from './source-file.client.js';

const files = new SourceFileClient();
const folder = join(packageRoot, 'test/fixtures/source-files');

test('PUB-3 a file is read up to its bound, and an empty or a larger one is refused', async () => {
  assert.equal(
    (await files.readBoundedBytes(folder, 'four-bytes.txt', 4)).toString(),
    'abc\n',
  );
  await assert.rejects(files.readBoundedBytes(folder, 'four-bytes.txt', 3), {
    code: 'file-too-large',
  });
  await assert.rejects(files.readBoundedBytes(folder, 'empty.txt', 4), {
    code: 'empty-file',
  });
});
