import { expect, test, vi } from 'vitest';

import { readAuthConfig } from './auth-config.rules.js';

const ENV = {
  APP_ORIGIN: 'http://127.0.0.1:3000',
  BETTER_AUTH_SECRET: 'placeholder-secret-of-32-letters',
  GITHUB_CLIENT_ID: 'client-id-value',
  GITHUB_CLIENT_SECRET: 'client-secret-value',
};

test('AN-1 the configuration holds the origin, the secret and the GitHub credentials', () => {
  const config = readAuthConfig(ENV);

  expect(config).toStrictEqual({
    origin: 'http://127.0.0.1:3000',
    secret: 'placeholder-secret-of-32-letters',
    githubClientId: 'client-id-value',
    githubClientSecret: 'client-secret-value',
  });
});

test('AN-1 the configuration holds the cookie prefix where one is given', () => {
  const config = readAuthConfig({
    ...ENV,
    BETTER_AUTH_COOKIE_PREFIX: 'offscreen-dev-1',
  });

  expect(config.cookiePrefix).toBe('offscreen-dev-1');
});

test('AN-61 a setting that only the process has is missing', () => {
  vi.stubEnv('APP_ORIGIN', 'https://ambient.example');

  expect(() => readAuthConfig({ ...ENV, APP_ORIGIN: undefined })).toThrow(
    new Error('Invalid authentication configuration: APP_ORIGIN'),
  );
});

// The whole message is compared, so no value of the environment is in it.
test.each([
  { setting: 'APP_ORIGIN', value: 'http://example.com' },
  { setting: 'BETTER_AUTH_SECRET', value: 'a-secret-that-is-too-short' },
  { setting: 'GITHUB_CLIENT_ID', value: '' },
  { setting: 'GITHUB_CLIENT_SECRET', value: '' },
  { setting: 'BETTER_AUTH_COOKIE_PREFIX', value: 'Has Space' },
  { setting: 'BETTER_AUTH_TELEMETRY', value: 'yes' },
  { setting: 'BETTER_AUTH_TRUSTED_ORIGINS', value: 'https://evil.example' },
  { setting: 'BETTER_AUTH_SECRETS', value: '1:another-secret' },
])(
  'AN-4 AN-64 the error of an invalid $setting names it and not its value',
  ({ setting, value }) => {
    expect(() => readAuthConfig({ ...ENV, [setting]: value })).toThrow(
      new Error(`Invalid authentication configuration: ${setting}`),
    );
  },
);

test('AN-4 AN-64 the error names every invalid setting and none of their values', () => {
  const env = {
    APP_ORIGIN: 'http://example.com',
    BETTER_AUTH_SECRET: 'short-secret-value',
  };

  expect(() => readAuthConfig(env)).toThrow(
    new Error(
      'Invalid authentication configuration: APP_ORIGIN, BETTER_AUTH_SECRET, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET',
    ),
  );
});
