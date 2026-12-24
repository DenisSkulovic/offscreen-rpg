// The private admin profile is read from a real file: its type, its mode and its size.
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
import { afterAll, test } from 'vitest';
import { createAdminLoginServices } from '../../src/admin.module.js';
import { expected, file } from '../fixtures/profile.js';

const { localSetup } = createAdminLoginServices();

const folder = mkdtempSync(join(tmpdir(), 'admin-profile-'));
afterAll(() => {
  rmSync(folder, { recursive: true, force: true });
});

test('only a private regular file is read', () => {
  const path = join(folder, '.env.admin');
  writeFileSync(path, file(), { mode: 0o600 });
  chmodSync(path, 0o600);
  assert.equal(localSetup.readProfile(path, expected).userId, 'owner-1');

  const link = join(folder, 'link');
  symlinkSync(path, link);
  assert.throws(() => localSetup.readProfile(link, expected));
  assert.throws(() => localSetup.readProfile(folder, expected));

  chmodSync(path, 0o640);
  assert.throws(() => localSetup.readProfile(path, expected), /0600/);

  chmodSync(path, 0o600);
  writeFileSync(path, 'x'.repeat(64 * 1024 + 1));
  assert.throws(() => localSetup.readProfile(path, expected), /too large/);
});
