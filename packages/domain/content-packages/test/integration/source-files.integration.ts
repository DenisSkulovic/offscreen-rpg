// What only a real file system shows: a link is seen as one, wherever it stands in the path.
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import { SourceFileClient } from '../../src/source-files/source-file.client.js';

const sourceFiles = new SourceFileClient();

let folder: string;
let source: string;
let outside: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'offscreen-content-packages-'));
  source = join(folder, 'source');
  outside = join(folder, 'outside');
  await mkdir(join(source, 'pages'), { recursive: true });
  await mkdir(outside);
  await writeFile(join(outside, 'secret.md'), 'secret');
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

test('CPK-18 a regular file below the source folder is read whole', async () => {
  await writeFile(join(source, 'pages', 'inside.md'), 'inside');
  const read = await sourceFiles.readFile(source, 'pages/inside.md', 6);
  assert.equal(read.toString('utf8'), 'inside');
});

test('CPK-28 a file that is a link out of the source folder is refused', async () => {
  await symlink(join(outside, 'secret.md'), join(source, 'link.md'));
  await assert.rejects(
    sourceFiles.readFile(source, 'link.md', 1024),
    /rejects symbolic link/,
  );
});

test('CPK-28 a folder that is a link out of the source folder is refused', async () => {
  await symlink(outside, join(source, 'escape'));
  await assert.rejects(
    sourceFiles.readFile(source, 'escape/secret.md', 1024),
    /rejects symbolic link/,
  );
});
