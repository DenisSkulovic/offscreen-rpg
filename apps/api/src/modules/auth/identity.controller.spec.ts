import assert from 'node:assert/strict';
import { test } from 'vitest';
import { stub } from '../../../test/fixtures/stub.js';
import { IdentityController } from './identity.controller.js';
import type { AuthenticatedRequest } from './session-check.service.js';

test("API-20 API-22 the answer is the verified session's user, whatever the request names", () => {
  const user = {
    id: 'user-1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: 'tag',
    accountTag: 'a',
  };
  // The stub refuses a read of the body, the headers or the query.
  const request = stub<AuthenticatedRequest>({ user });
  assert.equal(new IdentityController().me(request), user);
});

test.todo(
  'API-68 the session user changes their own display settings; an unknown one is 400',
);
