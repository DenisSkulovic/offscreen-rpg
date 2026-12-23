import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import {
  APIError,
  SessionService,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from '@offscreen/authn';
import { AuthGuard } from '../dist/src/modules/auth/auth.guard.js';
import { AuthOperations } from '../dist/src/modules/auth/auth-operations.state.js';
import { SessionCheckService } from '../dist/src/modules/auth/session-check.service.js';

const KEY = deriveOwnerTagKey('auth-guard-placeholder-secret-1234567890');

function guardFor(getSession) {
  return new AuthGuard(
    new SessionCheckService(
      new SessionService(() => ({ api: { getSession }, ownerTagKey: KEY })),
      new AuthOperations(),
    ),
    new Reflector(),
  );
}

function contextFor(headers) {
  const request = { headers };
  return {
    request,
    context: {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () =>
        function handler() {
          void 0;
        },
      getClass: () =>
        function Controller() {
          void 0;
        },
    },
  };
}

test('API-18 missing session is unauthorized and does not invent a player', async () => {
  const { context } = contextFor({});
  await assert.rejects(
    () => guardFor(async () => null).canActivate(context),
    UnauthorizedException,
  );
});

test('API-19 API-20 a Better Auth session is the authenticated user and only the cookie is forwarded', async () => {
  let seen;
  const guard = guardFor(async (input) => {
    seen = input;
    return {
      user: {
        id: 'github-user',
        name: 'GitHub Player',
        email: 'player@example.com',
      },
      session: { id: 'native-session' },
    };
  });
  const { request, context } = contextFor({
    cookie: 'session=1',
    'x-offscreen-actor-id': 'forged',
  });
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(request.user, {
    id: 'github-user',
    name: 'GitHub Player',
    email: 'player@example.com',
    ownerTag: deriveOwnerTag(KEY, 'github-user', 'native-session'),
  });
  assert.deepEqual([...seen.headers.keys()], ['cookie']);
  assert.deepEqual(seen.query, {
    disableCookieCache: true,
    disableRefresh: true,
  });
});

test('API-18 known native storage failure is a sanitized service unavailable', async () => {
  const guard = guardFor(async () => {
    throw APIError.from('INTERNAL_SERVER_ERROR', {
      code: 'FAILED_TO_GET_SESSION',
      message: 'postgres://leaked credential',
    });
  });
  await assert.rejects(
    () => guard.canActivate(contextFor({ cookie: 'session=1' }).context),
    (e) =>
      e instanceof ServiceUnavailableException &&
      e.message === 'Identity service unavailable',
  );
});

test('API-18 an unexpected failure never authenticates', async () => {
  const guard = guardFor(async () => {
    throw new Error('unexpected');
  });
  await assert.rejects(
    () => guard.canActivate(contextFor({ cookie: 'session=1' }).context),
    (e) => !(e instanceof UnauthorizedException) && e.message === 'unexpected',
  );
});
