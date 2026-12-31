import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ModulesContainer, Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import {
  APIError,
  SessionService,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from '@offscreen/authn';
import { currentUserSchema } from '@offscreen/authn/schemas';
import type { Request } from 'express';
import { everyRoute } from '../../../test/fixtures/every-route.js';
import { stub } from '../../../test/fixtures/stub.js';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import { AccountClosureController } from './account-closure.controller.js';
import { AuthOperations } from './auth-operations.state.js';
import { AuthGuard, ClosedAccountAllowed, Public } from './auth.guard.js';
import { SessionCheckService } from './session-check.service.js';

const KEY = deriveOwnerTagKey('auth-guard-placeholder-secret-1234567890');

type Source = ReturnType<ConstructorParameters<typeof SessionService>[0]>;

function guardFor(
  getSession: Source['api']['getSession'],
  readClosedAt = (): Promise<Date | undefined> => Promise.resolve(undefined),
) {
  const source = stub<Source>({
    api: stub<Source['api']>({ getSession }),
    ownerTagKey: KEY,
    accountTagKey: KEY,
  });
  const sessions = new SessionService(
    () => source,
    { readClosedAt },
    { warn: () => undefined },
  );
  return new AuthGuard(
    new SessionCheckService(sessions, new AuthOperations()),
    new Reflector(),
    new OperationTraceClient(),
  );
}

class Protected {
  handler() {
    void 0;
  }
}
@Public()
class Open {
  handler() {
    void 0;
  }
}
class Mixed {
  @Public()
  handler() {
    void 0;
  }
}

@ClosedAccountAllowed()
class ForClosed {
  handler() {
    void 0;
  }
}

/** The method Nest would call, read for its metadata and never called here. */
function handlerOf({ prototype }: typeof Protected) {
  const handler: unknown = Reflect.get(prototype, 'handler');
  assert.ok(handler instanceof Function);
  return handler;
}

function contextFor(
  headers: Request['headers'],
  type: typeof Protected = Protected,
) {
  const request = stub<Request>({ headers });
  return {
    request,
    context: new ExecutionContextHost([request], type, handlerOf(type)),
  };
}

test('API-16 a route or controller declared public is reached without any session lookup', async () => {
  const guard = guardFor(() => Promise.reject(new Error('looked up')));
  for (const type of [Open, Mixed]) {
    assert.equal(await guard.canActivate(contextFor({}, type).context), true);
  }
});

test('API-18 missing session is unauthorized and does not invent a player', async () => {
  const { request, context } = contextFor({});
  await assert.rejects(
    () => guardFor(() => Promise.resolve(null)).canActivate(context),
    UnauthorizedException,
  );
  assert.equal('user' in request, false);
});

const FOUND = () =>
  Promise.resolve({
    user: { id: 'u', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's', token: 't' },
  });

test('API-16 API-18 a session of a closed account is unauthorized, and a closure that cannot be read is unavailable', async () => {
  for (const [readClosedAt, refusal] of [
    [() => Promise.resolve(new Date()), UnauthorizedException],
    [() => Promise.reject(new Error('lost')), ServiceUnavailableException],
  ] as const) {
    const { request, context } = contextFor({ cookie: 'session=1' });
    await assert.rejects(
      () => guardFor(FOUND, readClosedAt).canActivate(context),
      refusal,
    );
    assert.equal('user' in request, false);
  }
});

test('API-131 a marked route admits the session of a closed account with its user and its closure', async () => {
  const closedAt = new Date('2026-12-01T10:00:00.000Z');
  const { request, context } = contextFor({ cookie: 'session=1' }, ForClosed);
  const guard = guardFor(FOUND, () => Promise.resolve(closedAt));
  assert.equal(await guard.canActivate(context), true);
  assert.equal(currentUserSchema.parse(Reflect.get(request, 'user')).id, 'u');
  assert.deepEqual(Reflect.get(request, 'closure'), {
    sessionId: 's',
    closedAt,
    restorableUntil: new Date('2026-12-31T10:00:00.000Z'),
  });
});

test('API-131 a marked route admits an open account without a closure, and nobody without a session', async () => {
  const open = contextFor({ cookie: 'session=1' }, ForClosed);
  assert.equal(await guardFor(FOUND).canActivate(open.context), true);
  assert.equal('closure' in open.request, false);
  const none = contextFor({}, ForClosed);
  await assert.rejects(
    () => guardFor(() => Promise.resolve(null)).canActivate(none.context),
    UnauthorizedException,
  );
});

test('API-20 a Better Auth session is the authenticated user and only the cookie is forwarded', async () => {
  let seen: Parameters<Source['api']['getSession']>[0] | undefined;
  const guard = guardFor((input) => {
    seen = input;
    return Promise.resolve({
      user: {
        id: 'github-user',
        name: 'GitHub Player',
        email: 'player@example.com',
      },
      session: { id: 'native-session', token: 'native-token' },
    });
  });
  const { request, context } = contextFor({
    cookie: 'session=1',
    'x-offscreen-actor-id': 'forged',
  });
  assert.equal(await guard.canActivate(context), true);
  const { accountTag, ...user } = currentUserSchema.parse(
    Reflect.get(request, 'user'),
  );
  assert.match(accountTag, /^v1\.account\.[0-9a-f]{64}$/);
  assert.deepEqual(user, {
    id: 'github-user',
    name: 'GitHub Player',
    email: 'player@example.com',
    ownerTag: deriveOwnerTag(KEY, {
      userId: 'github-user',
      sessionId: 'native-session',
    }),
  });
  assert.deepEqual([...(seen?.headers.keys() ?? [])], ['cookie']);
  assert.deepEqual(seen?.query, {
    disableCookieCache: true,
    disableRefresh: true,
  });
});

test('API-18 known native storage failure is a sanitized service unavailable', async () => {
  const guard = guardFor(() =>
    Promise.reject(
      APIError.from('INTERNAL_SERVER_ERROR', {
        code: 'FAILED_TO_GET_SESSION',
        message: 'postgres://leaked credential',
      }),
    ),
  );
  await assert.rejects(
    () => guard.canActivate(contextFor({ cookie: 'session=1' }).context),
    (error) =>
      error instanceof ServiceUnavailableException &&
      error.message === 'Identity service unavailable',
  );
});

test('API-18 an unexpected failure never authenticates', async () => {
  const guard = guardFor(() => Promise.reject(new Error('unexpected')));
  await assert.rejects(
    () => guard.canActivate(contextFor({ cookie: 'session=1' }).context),
    (error) =>
      !(error instanceof UnauthorizedException) &&
      error instanceof Error &&
      error.message === 'unexpected',
  );
});

test('API-131 of all controllers and handlers, only the account closure is open to a closed account', async () => {
  const app = await everyRoute();
  const controllers = [...app.get(ModulesContainer).values()].flatMap(
    (module) => [...module.controllers.values()].map((held) => held.metatype),
  );
  const marked = controllers.flatMap((controller) => {
    assert.ok(typeof controller === 'function');
    const prototype: unknown = controller.prototype;
    assert.ok(typeof prototype === 'object' && prototype !== null);
    return [
      controller,
      ...Object.values(Object.getOwnPropertyDescriptors(prototype)).map(
        (property): unknown => property.value,
      ),
    ].filter(
      (target) =>
        typeof target === 'function' &&
        Reflect.getMetadata('offscreen:closed-account', target) === true,
    );
  });
  assert.ok(controllers.length > 10);
  // A prototype also names its class, so each marked class is found twice.
  assert.deepEqual([...new Set(marked)], [AccountClosureController]);
});
