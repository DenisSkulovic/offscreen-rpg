import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expected, file } from '../../test/fixtures/profile.js';
import { expectedAllowanceRights } from './grant-file.rules.js';
import { LocalSetupService } from './local-setup.service.js';
import { LoginRightsRepository } from './login-rights.repository.js';
import { ProfileFileClient } from './profile-file.client.js';

/** The disk is the package's edge: it answers the profile text and records the path. */
class MemoryFiles extends ProfileFileClient {
  readonly read: string[] = [];
  override readPrivateFile(path: string): string {
    this.read.push(path);
    return file();
  }
}

const setup = () => {
  const files = new MemoryFiles();
  return {
    files,
    localSetup: new LocalSetupService(new LoginRightsRepository(), files),
  };
};

// Tests run from the package folder.
const grantFile = readFileSync(
  resolve('../../../infra/development/admin-allowance-grants.sql'),
  'utf8',
);

test('AD-55 the profile is read from the named file and checked against this checkout', () => {
  const { files, localSetup } = setup();
  const profile = localSetup.readProfile('/checkout/.env.admin', expected);
  assert.deepEqual(files.read, ['/checkout/.env.admin']);
  assert.equal(profile.userId, 'owner-1');
  assert.throws(() =>
    localSetup.readProfile('/x', {
      ...expected,
      environment: 'offscreen-ffffffffffffffff',
    }),
  );
});

test('AD-56 the allowance login is compared with the grant file, on the given connection: anything extra or missing is reported, once', async () => {
  const expected = expectedAllowanceRights(grantFile);
  const compare = (lines: string[]) =>
    setup().localSetup.checkAllowanceDatabaseRole(
      scriptedDatabase([
        {
          statement: 'WITH me AS (SELECT * FROM pg_roles',
          times: 1,
          answer: lines.map((line) => ({ line })),
        },
      ]).db,
      grantFile,
    );
  assert.deepEqual(await compare(expected), { unexpected: [], missing: [] });
  assert.deepEqual(
    await compare([
      ...expected.filter((line) => line !== 'schema public USAGE'),
      'table public.usage_account SELECT',
      'role membership',
      'role membership',
    ]),
    {
      unexpected: ['table public.usage_account SELECT', 'role membership'],
      missing: ['schema public USAGE'],
    },
  );
});

test('AD-57 an unreadable grant file is refused before the database is asked', async () => {
  const { db, statements } = scriptedDatabase();
  await assert.rejects(
    setup().localSetup.checkAllowanceDatabaseRole(db, 'DROP TABLE x;'),
    /cannot be checked/,
  );
  assert.deepEqual(statements, []);
});

test('AD-58 AD-59 AD-60 the ordinary login’s problems and the allowance role are asked of the given connection', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'audit AS (SELECT to_regclass',
      times: 1,
      answer: [{ problem: 'public.usage_limit can be written' }],
    },
    {
      statement: 'SELECT 1 AS found FROM pg_catalog.pg_roles',
      times: 1,
      answer: [{ found: 1 }],
    },
  ]);
  const { localSetup } = setup();
  assert.deepEqual(await localSetup.checkRuntimeDatabaseRole(db), [
    'public.usage_limit can be written',
  ]);
  assert.equal(await localSetup.allowanceRoleExists(db), true);
});
