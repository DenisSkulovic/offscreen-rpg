import assert from 'node:assert/strict';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.

test('AN-58 the root exposes exactly the declared runtime names', async () => {
  const api = await import('@offscreen/authn');
  assert.deepEqual(Object.keys(api).sort(), [
    'APIError',
    'OWNER_TAG_HEADER',
    'authOptions',
    'checkOwnerTag',
    'createAuth',
    'deriveOwnerTag',
    'deriveOwnerTagKey',
    'findUserIdByEmailForAdminSetup',
    'parseCookies',
    'readAuthConfig',
    'readUserSummariesForAdmin',
    'readUserSummaryForAdmin',
    'resolveSession',
    'toNodeHandler',
  ]);
});

test('AN-59 ./schemas exposes exactly the declared runtime names', async () => {
  const api = await import('@offscreen/authn/schemas');
  assert.deepEqual(Object.keys(api).sort(), [
    'OWNER_TAG_PATTERN',
    'currentUserSchema',
  ]);
});

test('AN-60 ./db exposes exactly the declared tables and relations', async () => {
  const api = await import('@offscreen/authn/db');
  assert.deepEqual(Object.keys(api).sort(), [
    'account',
    'accountRelations',
    'rateLimit',
    'session',
    'sessionRelations',
    'user',
    'userRelations',
    'verification',
  ]);
});
