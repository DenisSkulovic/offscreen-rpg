// Specification tests of the Admin profile on real files, and against the API's own reader of it.
// Needs the built `@offscreen/admin`.
import assert from 'node:assert/strict';
import { chmodSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'vitest';
import { createAdminLoginServices } from '../../../packages/domain/admin/dist/src/index.js';
import { projectName } from '../config/checkout.ts';
import { emit } from '../config/emit.ts';
import { readRole } from '../config/role.ts';
import {
  ADMIN_EXPIRY,
  ADMIN_USER,
  BAD_ADMIN_LINES,
  configuredAdmin,
  emitEnv,
  withAdminLine,
} from './config.fixture.ts';

const PROFILE = '.env.admin';

test.each([0o400, 0o640])(
  'DEV-63 an admin profile with the mode %o is refused, with the command that sets it',
  (mode) => {
    const dir = configuredAdmin();
    chmodSync(join(dir, PROFILE), mode);
    assert.throws(() => emit(dir, 'admin'), {
      message:
        /^\.env\.admin must (have mode 0600|not be readable by group or others); run: chmod 600 .*\.env\.admin$/,
    });
  },
);

test('an admin profile that is a symbolic link is refused', () => {
  const dir = configuredAdmin();
  rmSync(join(dir, PROFILE));
  symlinkSync(join(configuredAdmin(), PROFILE), join(dir, PROFILE));
  assert.throws(() => emit(dir, 'admin'), {
    message: '.env.admin must be a readable regular file',
  });
});

/** The profile as the API reads it at startup. */
function readAsApi(dir: string) {
  return createAdminLoginServices().localSetup.readProfile(join(dir, PROFILE), {
    environment: projectName(dir),
    cookiePrefix: projectName(dir),
    runtimeDatabaseUrl: readRole(dir, 'api').DATABASE_URL,
  });
}

test('the API profile reader accepts what setup writes', () => {
  const dir = configuredAdmin();
  const { userId, expiresAt, databaseUrl } = readAsApi(dir);
  assert.deepEqual(
    { userId, expiresAt, databaseUrl },
    {
      userId: ADMIN_USER,
      expiresAt: ADMIN_EXPIRY,
      databaseUrl: emitEnv(dir, 'admin').ADMIN_DATABASE_URL,
    },
  );
});

test.each(BAD_ADMIN_LINES)(
  'the API profile reader refuses what the launcher refuses: %s=%s',
  (key, value) => {
    const dir = configuredAdmin();
    withAdminLine(dir, key, value);
    assert.throws(() => readAsApi(dir), /./);
  },
);
