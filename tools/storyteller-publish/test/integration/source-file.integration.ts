// Reading release files that change while they are read (PUB-14), on real files: the change is made
// at the moment the file is opened, or once it is open, so no case depends on timing.
import assert from 'node:assert/strict';
import fs, {
  appendFileSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { onTestFinished, test } from 'vitest';
import { SourceFileClient } from '../../src/release-tree/source-file.client.js';

const files = new SourceFileClient();
const BOUND = 8;

/** A folder of the case's own that holds `PROFILE.md` with four bytes. */
function profileFolder() {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'storyteller-source-')));
  onTestFinished(() => {
    rmSync(base, { recursive: true, force: true });
  });
  const folder = join(base, 'novelist');
  mkdirSync(folder);
  const file = join(folder, 'PROFILE.md');
  writeFileSync(file, 'abcd');
  return { base, folder, file };
}

/** Runs `change` once the file was checked and before it is opened, or once it was opened and measured. */
function changeFile(
  when: 'before opening' | 'before reading',
  change: () => void,
) {
  const { open } = fs.promises;
  const replace = (replacement: typeof open) => {
    fs.promises.open = replacement;
    syncBuiltinESMExports();
  };
  replace(async (...args) => {
    if (when === 'before opening') {
      change();
      return open(...args);
    }
    const handle = await open(...args);
    const measure = handle.stat.bind(handle);
    Reflect.set(handle, 'stat', async () => {
      const measured = await measure();
      change();
      return measured;
    });
    return handle;
  });
  onTestFinished(() => {
    replace(open);
  });
}

test('PUB-14 a file replaced between its check and its opening is refused', async () => {
  const { base, folder, file } = profileFolder();
  changeFile('before opening', () => {
    writeFileSync(join(base, 'other'), 'evil');
    renameSync(join(base, 'other'), file);
  });
  await assert.rejects(files.readBoundedBytes(folder, 'PROFILE.md', BOUND), {
    code: 'unsafe-source-path',
  });
});

for (const [name, when, change, code] of [
  [
    'past its bound before it is opened',
    'before opening',
    (file: string) => {
      appendFileSync(file, 'efghi');
    },
    'file-too-large',
  ],
  [
    'past its bound while it is read',
    'before reading',
    (file: string) => {
      appendFileSync(file, 'efghi');
    },
    'file-too-large',
  ],
  [
    'within its bound while it is read',
    'before reading',
    (file: string) => {
      appendFileSync(file, 'e');
    },
    'read-error',
  ],
  [
    'to less while it is read',
    'before reading',
    (file: string) => {
      truncateSync(file, 2);
    },
    'read-error',
  ],
] as const) {
  test(`PUB-14 a file resized ${name} is refused as ${code}`, async () => {
    const { folder, file } = profileFolder();
    changeFile(when, () => {
      change(file);
    });
    await assert.rejects(files.readBoundedBytes(folder, 'PROFILE.md', BOUND), {
      code,
    });
  });
}

test('PUB-3 a file is not read through a symbolic link, at its folder or above it', async () => {
  const { base, folder } = profileFolder();
  symlinkSync(folder, join(base, 'link'), 'dir');
  symlinkSync(base, join(base, 'above'), 'dir');
  for (const linked of ['link', 'above/novelist']) {
    await assert.rejects(
      files.readBoundedBytes(join(base, linked), 'PROFILE.md', BOUND),
      { code: 'unsafe-source-path' },
    );
  }
});

test('PUB-2 a skills path that is no folder is an error, never a tree without skills', async () => {
  const { base, file } = profileFolder();
  assert.deepEqual(await files.listFoldersIfPresent(join(base, 'skills')), []);
  await assert.rejects(files.listFoldersIfPresent(file), { code: 'ENOTDIR' });
});
