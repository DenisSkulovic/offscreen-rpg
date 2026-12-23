import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseLocalAdminProfile } from '../src/local-profile/local-profile.rules.js';
import { expected, file, ID, PASSWORD, values } from './fixtures/profile.js';

test('AD-4 AD-6 one designation expands into its grants: reading oneself, the Usage and allowance of every account and the platform freeze', () => {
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

test('The private profile is small and exact: a file that is too large, or has extra or missing keys, is refused', () => {
  assert.throws(
    () => parseLocalAdminProfile('x'.repeat(64 * 1024 + 1), expected),
    /too large/,
  );
  assert.throws(() => parseLocalAdminProfile('ONLY=one\n', expected));
});
