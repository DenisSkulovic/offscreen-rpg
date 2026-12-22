import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as root from '@offscreen/authn';
import * as db from '@offscreen/authn/db';
import * as schemas from '@offscreen/authn/schemas';

// Post-build check of the public surface through the package's own export map.

test('AN-58 the root exposes exactly the declared runtime names', () => {
  assert.deepEqual(Object.keys(root).sort(), [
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

test('AN-59 ./schemas exposes exactly the declared runtime names', () => {
  assert.deepEqual(Object.keys(schemas).sort(), [
    'OWNER_TAG_PATTERN',
    'currentUserSchema',
  ]);
});

test('AN-60 ./db exposes exactly the declared tables and relations', () => {
  assert.deepEqual(Object.keys(db).sort(), [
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
