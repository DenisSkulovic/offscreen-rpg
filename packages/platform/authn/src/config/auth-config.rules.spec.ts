import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAuthConfig } from './auth-config.rules.js';

const SECRET = 'a'.repeat(32);
const valid = {
  APP_ORIGIN: 'http://127.0.0.1:3000',
  BETTER_AUTH_SECRET: SECRET,
  GITHUB_CLIENT_ID: 'client-id-value',
  GITHUB_CLIENT_SECRET: 'client-secret-value',
};

/** The error names exactly `variable` and echoes no value of the environment it was given. */
function refuses(env: Record<string, string | undefined>, variable: string) {
  assert.throws(
    () => readAuthConfig(env),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(
        error.message,
        `Invalid authentication configuration: ${variable}`,
      );
      for (const value of Object.values(env)) {
        if (value && value.length > 3) {
          assert.ok(!error.message.includes(value), value);
        }
      }
      return true;
    },
  );
}

test('AN-1 the configuration comes from the given environment only', () => {
  const ambient = process.env.APP_ORIGIN;
  process.env.APP_ORIGIN = 'https://ambient.example';
  try {
    assert.deepEqual(readAuthConfig(valid), {
      origin: 'http://127.0.0.1:3000',
      secret: SECRET,
      githubClientId: 'client-id-value',
      githubClientSecret: 'client-secret-value',
    });
    assert.equal(
      readAuthConfig({ ...valid, BETTER_AUTH_COOKIE_PREFIX: 'offscreen-dev-1' })
        .cookiePrefix,
      'offscreen-dev-1',
    );
    refuses({ ...valid, APP_ORIGIN: undefined }, 'APP_ORIGIN');
  } finally {
    if (ambient === undefined) {
      delete process.env.APP_ORIGIN;
    } else {
      process.env.APP_ORIGIN = ambient;
    }
  }
});

test('AN-2 AN-4 the origin is a bare HTTPS origin, or HTTP on loopback', () => {
  for (const origin of [
    'https://example.com',
    'http://localhost:3000',
    'http://127.0.0.1:3000',
  ]) {
    assert.equal(
      readAuthConfig({ ...valid, APP_ORIGIN: origin }).origin,
      origin,
    );
  }
  for (const origin of [
    'http://example.com',
    'https://user:password@example.com',
    'https://example.com/path',
    'https://example.com?key=secret',
    '//example.com',
  ]) {
    refuses({ ...valid, APP_ORIGIN: origin }, 'APP_ORIGIN');
  }
});

test('AN-3 AN-4 a short secret, a missing or empty GitHub credential and an invalid cookie prefix are refused', () => {
  refuses(
    { ...valid, BETTER_AUTH_SECRET: 's'.repeat(31) },
    'BETTER_AUTH_SECRET',
  );
  refuses({ ...valid, GITHUB_CLIENT_ID: undefined }, 'GITHUB_CLIENT_ID');
  refuses({ ...valid, GITHUB_CLIENT_SECRET: '' }, 'GITHUB_CLIENT_SECRET');
  for (const prefix of [
    '',
    ' ',
    'Offscreen',
    'a.b',
    'has space',
    'a'.repeat(64),
    '-slot',
  ]) {
    refuses(
      { ...valid, BETTER_AUTH_COOKIE_PREFIX: prefix },
      'BETTER_AUTH_COOKIE_PREFIX',
    );
  }
});

test('AN-4 every invalid variable is named, and no value is echoed', () => {
  assert.throws(
    () =>
      readAuthConfig({
        APP_ORIGIN: 'http://example.com',
        BETTER_AUTH_SECRET: 'short-secret-value',
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      for (const name of [
        'APP_ORIGIN',
        'BETTER_AUTH_SECRET',
        'GITHUB_CLIENT_ID',
        'GITHUB_CLIENT_SECRET',
      ]) {
        assert.ok(error.message.includes(name), name);
      }
      assert.ok(!error.message.includes('short-secret-value'));
      assert.ok(!error.message.includes('example.com'));
      return true;
    },
  );
});

test('AN-5 a value that would turn SDK telemetry on is refused', () => {
  for (const value of ['1', 'true', 'TRUE', 'yes']) {
    refuses(
      { ...valid, BETTER_AUTH_TELEMETRY: value },
      'BETTER_AUTH_TELEMETRY',
    );
  }
  for (const value of ['', '0', 'false', 'FALSE']) {
    assert.equal(
      readAuthConfig({ ...valid, BETTER_AUTH_TELEMETRY: value }).origin,
      valid.APP_ORIGIN,
    );
  }
});
