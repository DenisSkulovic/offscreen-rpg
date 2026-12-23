import assert from 'node:assert/strict';
import { test } from 'node:test';
import { authEnvSchema } from './auth-config.schema.js';

const valid = {
  APP_ORIGIN: 'https://example.com',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  GITHUB_CLIENT_ID: 'i',
  GITHUB_CLIENT_SECRET: 's',
};
const accepts = (changed: Record<string, string>) =>
  authEnvSchema.safeParse({ ...valid, ...changed }).success;

test('AN-2 an origin has no trailing slash, query or other scheme, and HTTP is for the two loopback names only', () => {
  assert.equal(accepts({ APP_ORIGIN: 'https://example.com:8443' }), true);
  for (const origin of [
    'https://example.com/',
    'https://example.com#x',
    'ftp://localhost',
    'http://[::1]:3000',
    'http://localhost.example.com',
    'not a url',
    '',
  ]) {
    assert.equal(accepts({ APP_ORIGIN: origin }), false, origin);
  }
});

test('AN-3 a secret of 32 characters and one-character credentials are enough, and an empty client id is not', () => {
  assert.equal(accepts({}), true);
  assert.equal(accepts({ GITHUB_CLIENT_ID: '' }), false);
});

test('AN-3 a cookie prefix is one lowercase DNS label of at most 63 characters', () => {
  for (const prefix of ['a', '7', 'a-b', 'a'.repeat(63)]) {
    assert.equal(accepts({ BETTER_AUTH_COOKIE_PREFIX: prefix }), true, prefix);
  }
  for (const prefix of ['a-', 'a_b', 'a\nb', 'a'.repeat(64)]) {
    assert.equal(accepts({ BETTER_AUTH_COOKIE_PREFIX: prefix }), false, prefix);
  }
});
