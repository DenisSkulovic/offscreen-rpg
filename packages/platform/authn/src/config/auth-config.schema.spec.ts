import { expect, test } from 'vitest';

import { authEnvSchema } from './auth-config.schema.js';

/** Whether an environment that is otherwise valid is accepted with this change. */
function accepts(changes: Record<string, string | undefined>): boolean {
  return authEnvSchema.safeParse({
    APP_ORIGIN: 'https://example.com',
    BETTER_AUTH_SECRET: 's'.repeat(32),
    GITHUB_CLIENT_ID: 'i',
    GITHUB_CLIENT_SECRET: 's',
    ...changes,
  }).success;
}

test.each([
  { origin: 'https://example.com' },
  { origin: 'https://example.com:8443' },
  { origin: 'http://localhost:3000' },
  { origin: 'http://127.0.0.1:3000' },
])('AN-2 the origin $origin is accepted', ({ origin }) => {
  expect(accepts({ APP_ORIGIN: origin })).toBe(true);
});

test.each([
  { origin: undefined },
  { origin: '' },
  { origin: 'not a url' },
  { origin: '//example.com' },
  { origin: 'ftp://localhost' },
  { origin: 'http://example.com' },
  { origin: 'http://localhost.example.com' },
  { origin: 'http://[::1]:3000' },
  { origin: 'https://example.com/' },
  { origin: 'https://example.com/path' },
  { origin: 'https://example.com?key=value' },
  { origin: 'https://example.com#x' },
  { origin: 'https://user:password@example.com' },
])('AN-2 the origin $origin is refused', ({ origin }) => {
  expect(accepts({ APP_ORIGIN: origin })).toBe(false);
});

test.each([
  { length: 31, accepted: false },
  { length: 32, accepted: true },
])(
  'AN-3 a secret of $length characters is accepted: $accepted',
  ({ length, accepted }) => {
    expect(accepts({ BETTER_AUTH_SECRET: 's'.repeat(length) })).toBe(accepted);
  },
);

test('AN-3 a missing secret is refused', () => {
  expect(accepts({ BETTER_AUTH_SECRET: undefined })).toBe(false);
});

test.each([
  { setting: 'GITHUB_CLIENT_ID', value: undefined },
  { setting: 'GITHUB_CLIENT_ID', value: '' },
  { setting: 'GITHUB_CLIENT_SECRET', value: undefined },
  { setting: 'GITHUB_CLIENT_SECRET', value: '' },
])('AN-62 a $setting of $value is refused', ({ setting, value }) => {
  expect(accepts({ [setting]: value })).toBe(false);
});

test.each([
  { prefix: undefined },
  { prefix: 'a' },
  { prefix: '7' },
  { prefix: 'a-b' },
  { prefix: 'a'.repeat(63) },
])('AN-63 the cookie prefix $prefix is accepted', ({ prefix }) => {
  expect(accepts({ BETTER_AUTH_COOKIE_PREFIX: prefix })).toBe(true);
});

test.each([
  { prefix: '' },
  { prefix: ' ' },
  { prefix: '-a' },
  { prefix: 'a-' },
  { prefix: 'a.b' },
  { prefix: 'a_b' },
  { prefix: 'a b' },
  { prefix: 'a\nb' },
  { prefix: 'Offscreen' },
  { prefix: 'a'.repeat(64) },
])('AN-63 the cookie prefix $prefix is refused', ({ prefix }) => {
  expect(accepts({ BETTER_AUTH_COOKIE_PREFIX: prefix })).toBe(false);
});

test.each([
  { setting: 'BETTER_AUTH_TRUSTED_ORIGINS', value: 'https://evil.example' },
  { setting: 'BETTER_AUTH_SECRETS', value: '1:another-secret' },
])('AN-88 a $setting of the SDK is refused', ({ setting, value }) => {
  expect(accepts({ [setting]: '' })).toBe(true);
  expect(accepts({ [setting]: value })).toBe(false);
});

test.each([
  { value: undefined, accepted: true },
  { value: '', accepted: true },
  { value: '0', accepted: true },
  { value: 'false', accepted: true },
  { value: 'FALSE', accepted: true },
  { value: '1', accepted: false },
  { value: 'true', accepted: false },
  { value: 'TRUE', accepted: false },
  { value: 'yes', accepted: false },
])(
  'AN-5 the telemetry value $value is accepted: $accepted',
  ({ value, accepted }) => {
    expect(accepts({ BETTER_AUTH_TELEMETRY: value })).toBe(accepted);
  },
);
