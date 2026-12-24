import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'vitest';
import { SourceFileClient } from '../../src/source-files/source-file.client.js';

const sourceFiles = new SourceFileClient();
const readSourceFile = (root: string, path: string, maxBytes: number) =>
  sourceFiles.readFile(root, path, maxBytes);

async function withTempDir(run: (root: string) => Promise<void>) {
  const root = await mkdtemp(join(tmpdir(), 'offscreen-content-packages-'));
  try {
    await run(root);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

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
