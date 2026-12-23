import assert from 'node:assert/strict';
import {
  cp,
  mkdir,
  mkdtemp,
  open,
  rm,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { SourceFileClient } from '../../dist/source-files/source-file.client.js';
import { createContentPackageServices } from '../../dist/index.js';

const { starterReleases } = createContentPackageServices();
const readStarterRelease = (dir) => starterReleases.read(dir);
const sourceFiles = new SourceFileClient();
const readSourceFile = (...args) => sourceFiles.readFile(...args);

async function withTempDir(run) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-content-packages-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

test('readSourceFile reads nested regular files with exact bytes', async () => {
  await withTempDir(async (root) => {
    const source = join(root, 'source');
    await mkdir(join(source, 'notes'), { recursive: true });
    await writeFile(join(source, 'notes', 'entry.md'), 'alpha-beta-gamma');
    const bytes = await readSourceFile(source, 'notes/entry.md', 1024);
    assert.equal(bytes.toString('utf8'), 'alpha-beta-gamma');
  });
});

test('CPK-18 readSourceFile rejects traversal, symlinks, directories and byte limits', async () => {
  await withTempDir(async (root) => {
    const source = join(root, 'source');
    const outside = join(root, 'outside');
    await mkdir(source, { recursive: true });
    await mkdir(outside, { recursive: true });
    await writeFile(join(source, 'inside.md'), 'inside');
    await writeFile(join(outside, 'outside.md'), 'outside');
    await writeFile(join(source, 'exact.bin'), Buffer.alloc(32, 0x61));

    await assert.rejects(
      readSourceFile(source, '../outside/outside.md', 1024),
      /path is invalid|escapes source directory/,
    );

    await symlink(join(outside, 'outside.md'), join(source, 'final-link.md'));
    await assert.rejects(
      readSourceFile(source, 'final-link.md', 1024),
      /rejects symbolic link/,
    );

    await mkdir(join(source, 'pages'), { recursive: true });
    await symlink(outside, join(source, 'escape'));
    await assert.rejects(
      readSourceFile(source, 'escape/outside.md', 1024),
      /rejects symbolic link/,
    );

    await symlink(
      join(source, 'inside.md'),
      join(source, 'pages', 'inner-link.md'),
    );
    await assert.rejects(
      readSourceFile(source, 'pages/inner-link.md', 1024),
      /rejects symbolic link/,
    );

    await assert.rejects(
      readSourceFile(source, 'pages', 1024),
      /requires a regular file/,
    );

    const exact = await readSourceFile(source, 'exact.bin', 32);
    assert.equal(exact.length, 32);

    await assert.rejects(
      readSourceFile(source, 'exact.bin', 31),
      /exceeds byte limit/,
    );
  });
});

test('readSourceFile allocates for the file, not for the limit', async () => {
  await withTempDir(async (root) => {
    await writeFile(join(root, 'small.md'), 'ten bytes!');
    const bytes = await readSourceFile(root, 'small.md', 256 * 1024);
    assert.equal(bytes.toString('utf8'), 'ten bytes!');
    assert.equal(bytes.buffer.byteLength, 11);
  });
});

test('readSourceFile refuses a file whose size differs from its opened size', async (t) => {
  await withTempDir(async (root) => {
    const path = join(root, 'body.md');
    await writeFile(path, 'stable body');
    const handle = await open(path);
    const fileHandle = Object.getPrototypeOf(handle);
    await handle.close();
    const realStat = fileHandle.stat;
    // The opened size the reader sees is one byte off from what it then reads:
    // a smaller one is a file that grew after opening, a larger one a file that shrank.
    for (const offset of [-1, 1]) {
      const mocked = t.mock.method(fileHandle, 'stat', async function () {
        const stats = await realStat.call(this);
        stats.size += offset;
        return stats;
      });
      await assert.rejects(
        readSourceFile(root, 'body.md', 1024),
        /changed size while reading/,
      );
      mocked.mock.restore();
    }
    assert.equal(
      (await readSourceFile(root, 'body.md', 1024)).toString('utf8'),
      'stable body',
    );
  });
});

test('a release whose body is a symbolic link is refused', async () => {
  await withTempDir(async (root) => {
    const release = join(root, 'release');
    await cp(new URL('../fixtures/starter', import.meta.url), release, {
      recursive: true,
    });
    const body = join(release, 'templates/sample-template.md');
    const target = join(root, 'outside.md');
    await writeFile(target, 'The tide went out and did not return.\n');
    await unlink(body);
    await symlink(target, body);
    await assert.rejects(readStarterRelease(release), /symbolic link/);
  });
});
