// Specification test of the stub for edited files (CFG-17).
import assert from 'node:assert/strict';
import { lstat, open } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const { editFiles } = await import(
  import.meta.resolve('@offscreen/config/edited-files')
);

const root = fileURLToPath(new URL('..', import.meta.url));

async function read(name) {
  const handle = await open(join(root, name));
  try {
    const buffer = Buffer.alloc((await handle.stat()).size);
    await handle.read(buffer, 0, buffer.length, 0);
    return buffer.toString();
  } finally {
    await handle.close();
  }
}

test('CFG-17 a named file reads as edited for one test, and the others as they are', async (t) => {
  const real = await read('package.json');
  const readme = await read('README.md');
  await t.test('edited', async (edited) => {
    editFiles(edited, root, { 'package.json': '{}' });
    assert.equal(await read('package.json'), '{}');
    const metadata = await lstat(join(root, 'package.json'));
    assert.equal(metadata.size, 2);
    assert.ok(metadata.isFile() && !metadata.isSymbolicLink());
    assert.equal(await read('README.md'), readme);
  });
  assert.equal(await read('package.json'), real);
});
