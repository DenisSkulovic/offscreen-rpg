import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AUTH_PATHS } from './auth-routes.schema.js';

test('API-17 API-80 the described authentication operations are the three that are mounted, all public', () => {
  const described = Object.entries(AUTH_PATHS).flatMap(([path, item]) =>
    (['get', 'post'] as const).flatMap((method) => {
      const operation = item[method];
      if (operation === undefined) {
        return [];
      }
      assert.deepEqual(operation.security, []);
      return `${method} ${path}`;
    }),
  );
  assert.deepEqual(described, [
    'post /api/auth/sign-in/social',
    'get /api/auth/callback/github',
    'post /api/auth/sign-out',
  ]);
});
