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
import { after, test } from 'node:test';
import {
  parseLocalAdminProfile,
  readLocalAdminProfile,
} from '../src/local-profile.js';

const PROJECT = 'offscreen-0123456789abcdef';
const ID = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const PASSWORD = 'a'.repeat(43);
const expected = {
  environment: PROJECT,
  cookiePrefix: PROJECT,
  runtimeDatabaseUrl: `postgresql://game_runtime:${PASSWORD}@127.0.0.1:5433/game`,
};
const values = {
  ADMIN_PROJECT: PROJECT,
  ADMIN_USER_ID: 'owner-1',
  ADMIN_DESIGNATION_ID: ID,
  ADMIN_EXPIRES_AT: '2026-12-15T10:00:00.000Z',
  ADMIN_DATABASE_URL: `postgresql://game_admin_allowance:${PASSWORD}@127.0.0.1:5433/game`,
};
const file = (changes: Record<string, string> = {}) =>
  Object.entries({ ...values, ...changes })
    .map(([key, value]) => `${key}=${value}\n`)
    .join('');

test('one designation expands into its grants: reading oneself, the Usage and allowance of every account and the platform freeze', () => {
  const profile = parseLocalAdminProfile(file(), expected);
  assert.deepEqual(
    profile.grants.map((grant) => [grant.action, grant.resourceUserId]),
    [
      ['control.enter', null],
      ['account.summary.read', 'owner-1'],
      ['account.usage.read', null],
      ['account.allowance.set', null],
      ['platform.freeze.set', null],
    ],
  );
  assert.ok(Object.isFrozen(profile.grants));
  assert.ok(profile.grants.every((grant) => Object.isFrozen(grant)));
});

test('anything that does not match this checkout is refused, without echoing it', () => {
  const otherUrl = (change: (url: string) => string) => ({
    ADMIN_DATABASE_URL: change(values.ADMIN_DATABASE_URL),
  });
  const wrong = [
    file({ ADMIN_PROJECT: 'offscreen-ffffffffffffffff' }),
    file({ ADMIN_DESIGNATION_ID: 'not-a-uuid' }),
    // Refused by the launcher's reader too.
    file({ ADMIN_DESIGNATION_ID: '00000000-0000-0000-0000-000000000000' }),
    file({ ADMIN_DESIGNATION_ID: ID.toUpperCase() }),
    file({ ADMIN_EXPIRES_AT: '2026-12-15T10:00Z' }),
    file({ ADMIN_EXPIRES_AT: '2026-02-30T10:00:00Z' }),
    file({ ADMIN_EXPIRES_AT: '2026-12-15' }),
    file(
      otherUrl((url) => url.replace('game_admin_allowance', 'game_runtime')),
    ),
    file(otherUrl((url) => url.replace('127.0.0.1', 'db.example.test'))),
    file(otherUrl((url) => url.replace('5433', '5999'))),
    file(otherUrl((url) => url.replace('/game', '/other'))),
    file(otherUrl((url) => `${url}?host=db.example.test`)),
    file({ EXTRA: '1' }),
    `${file()}ADMIN_USER_ID=owner-2\n`,
    file().replace(/ADMIN_USER_ID=.*\n/, ''),
    file().trimEnd(),
    file({ ADMIN_USER_ID: '"owner-1"' }),
  ];
  for (const text of wrong) {
    assert.throws(
      () => parseLocalAdminProfile(text, expected),
      (error: Error) => !error.message.includes(PASSWORD),
    );
  }
  assert.throws(
    () =>
      parseLocalAdminProfile(file(), {
        ...expected,
        runtimeDatabaseUrl: expected.runtimeDatabaseUrl.replace(
          'game_runtime',
          'game_migrate',
        ),
      }),
    /game_runtime/,
  );
  assert.throws(() =>
    parseLocalAdminProfile(file(), {
      ...expected,
      cookiePrefix: 'offscreen-ffffffffffffffff',
    }),
  );
});

const folder = mkdtempSync(join(tmpdir(), 'admin-profile-'));
after(() => {
  rmSync(folder, { recursive: true, force: true });
});

test('only a private regular file is read', () => {
  const path = join(folder, '.env.admin');
  writeFileSync(path, file(), { mode: 0o600 });
  chmodSync(path, 0o600);
  assert.equal(readLocalAdminProfile(path, expected).userId, 'owner-1');

  const link = join(folder, 'link');
  symlinkSync(path, link);
  assert.throws(() => readLocalAdminProfile(link, expected));
  assert.throws(() => readLocalAdminProfile(folder, expected));

  chmodSync(path, 0o640);
  assert.throws(() => readLocalAdminProfile(path, expected), /0600/);

  chmodSync(path, 0o600);
  writeFileSync(path, 'x'.repeat(64 * 1024 + 1));
  assert.throws(() => readLocalAdminProfile(path, expected), /too large/);
});

test('The private profile is small and exact: a file with extra or missing keys is refused', () => {
  const path = join(folder, '.env.admin-bad');
  writeFileSync(path, 'ONLY=one\n', { mode: 0o600 });
  chmodSync(path, 0o600);
  assert.throws(() => readLocalAdminProfile(path, expected));
});
