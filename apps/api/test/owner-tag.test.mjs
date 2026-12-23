import assert from 'node:assert/strict';
import { test } from 'node:test';
import 'reflect-metadata';
import { Controller, Get, Module, UseGuards } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import {
  SessionService,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from '@offscreen/authn';
import { AuthGuard } from '../dist/src/modules/auth/auth.guard.js';
import { AuthOperations } from '../dist/src/modules/auth/auth-operations.state.js';
import { OwnerTagGuard } from '../dist/src/modules/auth/owner-tag.guard.js';
import { SessionCheckService } from '../dist/src/modules/auth/session-check.service.js';
import { inMemory } from './fixtures/in-memory.mjs';

const KEY = deriveOwnerTagKey('owner-tag-placeholder-secret-1234567890ab');
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
let sessionId = 'session-1';
let calls = 0;

class SpyController {
  hit() {
    calls += 1;
    return { ok: true };
  }
}
Reflect.decorate(
  [UseGuards(AuthGuard, OwnerTagGuard), Get('spy')],
  SpyController.prototype,
  'hit',
  Reflect.getOwnPropertyDescriptor(SpyController.prototype, 'hit'),
);
Reflect.decorate([Controller('t')], SpyController);

async function startApp() {
  const auth = {
    ownerTagKey: KEY,
    api: {
      getSession: async () => ({ user: USER, session: { id: sessionId } }),
    },
  };
  function TestModule() {
    void 0;
  }
  Reflect.decorate(
    [
      Module({
        controllers: [SpyController],
        providers: [
          AuthGuard,
          OwnerTagGuard,
          AuthOperations,
          SessionCheckService,
          { provide: SessionService, useValue: new SessionService(() => auth) },
        ],
      }),
    ],
    TestModule,
  );
  const app = await NestFactory.create(TestModule, { logger: false });
  return app;
}

const tag = (id) => deriveOwnerTag(KEY, USER.id, id);

test('API-23 guard outcomes: missing 428, malformed and duplicate 400, unequal 409, equal 200', async () => {
  const app = await startApp();
  try {
    const { fetch, request, url: origin } = await inMemory(app);
    const url = `${origin}/t/spy`;
    const good = tag('session-1');
    const get = (headers) =>
      fetch(url, { headers: { cookie: 's=1', ...headers } });
    const refusal = async (response, status, code) => {
      assert.equal(response.status, status);
      assert.equal((await response.json()).code, code);
    };
    calls = 0;
    await refusal(await get({}), 428, 'web_owner_required');
    await refusal(
      await get({ 'x-offscreen-owner': 'nope' }),
      400,
      'web_owner_malformed',
    );
    await refusal(
      await get({ 'x-offscreen-owner': `${good}, ${good}` }),
      400,
      'web_owner_malformed',
    );
    await refusal(
      await get({ 'x-offscreen-owner': tag('other') }),
      409,
      'web_owner_changed',
    );
    assert.equal(calls, 0, 'the controller never ran for a refusal');
    // Two separate header lines are a duplicate even when equal.
    const dup = await new Promise((resolve, reject) => {
      const r = request({
        path: '/t/spy',
        headers: { cookie: 's=1', 'x-offscreen-owner': [good, good] },
      });
      r.on('response', (res) => {
        res.resume();
        resolve(res.statusCode);
      });
      r.on('error', reject);
      r.end();
    });
    assert.equal(dup, 400);
    assert.equal(calls, 0);
    const ok = await get({ 'x-offscreen-owner': good });
    assert.equal(ok.status, 200);
    assert.equal(calls, 1);
    // Re-login: the old tag is refused.
    sessionId = 'session-2';
    await refusal(
      await get({ 'x-offscreen-owner': good }),
      409,
      'web_owner_changed',
    );
    assert.equal(
      (await get({ 'x-offscreen-owner': tag('session-2') })).status,
      200,
    );
  } finally {
    sessionId = 'session-1';
    await app.close();
  }
});
