// Specification test of the stub for edited files (CFG-17).
import assert from 'node:assert/strict';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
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

test('CFG-17 synchronous reads and listings see edited, added and removed files, for one test', async (t) => {
  const at = (name) => join(root, name);
  const listed = readdirSync(root);
  await t.test('edited', async (edited) => {
    editFiles(edited, root, {
      'package.json': '{}',
      'README.md': null,
      'added/one.txt': 'one',
    });
    assert.equal(readFileSync(at('package.json'), 'utf8'), '{}');
    assert.equal(readFileSync(at('package.json')).toString(), '{}');
    assert.equal(lstatSync(at('package.json')).size, 2);
    assert.ok(existsSync(at('added/one.txt')));
    assert.ok(lstatSync(at('added')).isDirectory());
    assert.deepEqual(readdirSync(at('added')), ['one.txt']);
    assert.deepEqual(
      readdirSync(root),
      [...listed.filter((name) => name !== 'README.md'), 'added'].sort(),
    );
    const kinds = readdirSync(root, { withFileTypes: true });
    assert.ok(kinds.find(({ name }) => name === 'added').isDirectory());
    assert.ok(kinds.find(({ name }) => name === 'package.json').isFile());
    assert.equal(existsSync(at('README.md')), false);
    for (const reads of [
      () => readFileSync(at('README.md')),
      () => lstatSync(at('README.md')),
    ]) {
      assert.throws(reads, { code: 'ENOENT' });
    }
    await assert.rejects(lstat(at('README.md')), { code: 'ENOENT' });
    await assert.rejects(open(at('README.md')), { code: 'ENOENT' });
  });
  assert.deepEqual(readdirSync(root), listed);
  assert.ok(existsSync(at('README.md')));
});

test('CFG-17 the named files exist in a folder that does not', (t) => {
  editFiles(t, '/nowhere', { 'a/b.txt': 'b' });
  assert.deepEqual(readdirSync('/nowhere'), ['a']);
  assert.equal(readFileSync('/nowhere/a/b.txt', 'utf8'), 'b');
  assert.throws(() => readdirSync('/nowhere/c'), { code: 'ENOENT' });
});
