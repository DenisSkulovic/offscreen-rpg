// The private admin profile is read from a real file: what kind of file it is, and its mode.
import assert from 'node:assert/strict';
import {
  chmodSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, test } from 'vitest';
import { createAdminLoginServices } from '../../src/admin.module.js';
import { expected, file } from '../fixtures/profile.js';

const { localSetup } = createAdminLoginServices();

let folder: string;
let path: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'admin-profile-'));
  path = join(folder, '.env.admin');
  writeFileSync(path, file(), { mode: 0o600 });
});
afterEach(() => {
  rmSync(folder, { recursive: true, force: true });
});

test('AD-55 a private regular file is read', () => {
  assert.equal(localSetup.readProfile(path, expected).userId, 'owner-1');
});

test('AD-55 a link to the private file is refused', () => {
  const link = join(folder, 'link');
  symlinkSync(path, link);
  assert.throws(
    () => localSetup.readProfile(link, expected),
    /readable regular file/,
  );
});

test('AD-55 a file others may read is refused', () => {
  chmodSync(path, 0o640);
  assert.throws(() => localSetup.readProfile(path, expected), /0600/);
});
