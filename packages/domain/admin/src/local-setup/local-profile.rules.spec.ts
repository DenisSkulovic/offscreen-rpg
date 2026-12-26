import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  findFileProblem,
  parseLocalAdminProfile,
} from './local-profile.rules.js';
import {
  expected,
  file,
  ID,
  PASSWORD,
  values,
} from '../../test/fixtures/profile.js';

test('AD-6 one designation expands into its grants: reading oneself, the Usage and allowance of every account and the platform freeze', () => {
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

test('AD-55 anything that does not match this checkout is refused, without echoing it', () => {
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

test('AD-55 AD-66 The private profile is small and exact: a file that is too large, or has extra or missing keys, is refused', () => {
  assert.throws(
    () => parseLocalAdminProfile('x'.repeat(64 * 1024 + 1), expected),
    /too large/,
  );
  assert.throws(() => parseLocalAdminProfile('ONLY=one\n', expected));
});

test('AD-4 the profile gives its own user, designation, expiry and login, and nothing can change it', () => {
  const profile = parseLocalAdminProfile(file(), expected);
  assert.deepEqual(
    [
      profile.environment,
      profile.userId,
      profile.designationId,
      profile.expiresAt,
      profile.databaseUrl,
    ],
    [
      expected.environment,
      'owner-1',
      ID,
      '2026-12-15T10:00:00.000Z',
      values.ADMIN_DATABASE_URL,
    ],
  );
  assert.ok(Object.isFrozen(profile));
  for (const grant of profile.grants) {
    assert.deepEqual(
      [
        grant.actorUserId,
        grant.designationId,
        grant.environment,
        grant.purpose,
        grant.expiresAt,
      ],
      [
        'owner-1',
        ID,
        expected.environment,
        'local-development-administration',
        '2026-12-15T10:00:00.000Z',
      ],
    );
  }
});

test('AD-66 a profile of 64 KiB is read and one byte more is too large', () => {
  const sized = (bytes: number) => `${'x'.repeat(bytes - 1)}\n`;
  assert.throws(
    () => parseLocalAdminProfile(sized(64 * 1024), expected),
    /KEY=value/,
  );
  assert.throws(
    () => parseLocalAdminProfile(sized(64 * 1024 + 1), expected),
    /too large/,
  );
});

test('AD-55 only a regular file of this user with mode 0600 is trusted', () => {
  const stat = (mode: number, uid = 1000, file = true) => ({
    isFile: () => file,
    uid,
    mode,
  });
  assert.equal(findFileProblem(stat(0o100600), 1000), undefined);
  assert.equal(findFileProblem(stat(0o100600, 5), undefined), undefined);
  assert.equal(
    findFileProblem(stat(0o100600, 1000, false), 1000),
    'must be a regular file',
  );
  assert.equal(
    findFileProblem(stat(0o100600, 0), 1000),
    'must be owned by this user',
  );
  for (const mode of [0o100400, 0o100700, 0o100640, 0o100604, 0o100200]) {
    assert.equal(
      findFileProblem(stat(mode), 1000),
      'must have mode 0600',
      mode.toString(8),
    );
  }
});
