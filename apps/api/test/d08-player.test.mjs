/* global Headers */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { readD08Binding } from '../dist/src/application/config.js';
import { resolveD08Player } from '../dist/src/application/identity/player.js';
import { resolveNativePlayerProof } from '../dist/src/modules/auth/native-player-proof.js';
import {
  deriveStaffOwnerTag,
  derivePlayerOwnerTag,
} from '../dist/src/modules/auth/web-owner-tag.js';

const SECRET = 'unit-test-signing-secret-not-real';
const COOKIE = 'dev-1.session_token=opaque-cookie-value';
const PEER = '127.0.0.1';

const sessionOf = (userId, sessionId) => ({
  user: { id: userId, name: `N ${userId}`, email: `${userId}@example.test` },
  session: { id: sessionId, createdAt: new Date(0) },
});
const tag = (u, s) => derivePlayerOwnerTag(SECRET, { userId: u, sessionId: s });

/** Controlled native promise; records every call. */
function controlled() {
  const calls = [];
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return {
    calls,
    resolve,
    reject,
    auth: {
      api: {
        getSession(args) {
          calls.push(args);
          return promise;
        },
      },
    },
  };
}
const cred = (expectedTag, cookie = COOKIE) => ({
  cookie,
  peerIp: PEER,
  expectedTag,
});

test('helper: exact header subset, both disable flags, one native call, real HMAC', async () => {
  const c = controlled();
  const p = resolveD08Player(c.auth, cred(tag('A', 'A1')), SECRET);
  assert.equal(c.calls.length, 1);
  c.resolve(sessionOf('A', 'A1'));
  const r = await p;
  assert.deepEqual(r, {
    kind: 'admitted',
    accountId: 'A',
    ownerTag: tag('A', 'A1'),
  });
  assert.equal(c.calls.length, 1);
  const { headers, query } = c.calls[0];
  assert.deepEqual([...headers.keys()].sort(), [
    'cookie',
    'x-offscreen-client-ip',
  ]);
  assert.equal(headers.get('cookie'), COOKIE);
  assert.equal(headers.get('x-offscreen-client-ip'), PEER);
  assert.deepEqual(query, { disableRefresh: true, disableCookieCache: true });
  assert.ok(!JSON.stringify(r).includes(SECRET));
  assert.ok(!('sessionId' in r));
});

test('extracted proof helper keeps exception types', async () => {
  const none = { api: { getSession: async () => null } };
  await assert.rejects(
    resolveNativePlayerProof(none, new Headers(), SECRET),
    (e) => e instanceof UnauthorizedException,
  );
  const boom = {
    api: {
      getSession: async () => {
        throw new Error('db secret');
      },
    },
  };
  await assert.rejects(
    resolveNativePlayerProof(boom, new Headers(), SECRET),
    (e) => e instanceof ServiceUnavailableException,
  );
});

test('owner A1 / A2 / B: same session admits; other session or owner is 409 mapping', async () => {
  const a1 = tag('A', 'A1');
  const run = async (session, expected) => {
    const c = controlled();
    c.resolve(session);
    const r = await resolveD08Player(c.auth, cred(expected), SECRET);
    assert.equal(c.calls.length, 1);
    return r;
  };
  assert.equal((await run(sessionOf('A', 'A1'), a1)).kind, 'admitted');
  assert.deepEqual(await run(sessionOf('A', 'A2'), a1), {
    kind: 'refused',
    code: 'web_owner_changed',
  });
  assert.deepEqual(await run(sessionOf('B', 'B1'), a1), {
    kind: 'refused',
    code: 'web_owner_changed',
  });
});

test('valid staff tag mismatches player proof: no false grant', async () => {
  const staff = deriveStaffOwnerTag(SECRET, {
    authUserId: 'A',
    authSessionId: 'A1',
    adminSessionId: 'adm',
    staffPrincipalId: 'sp',
    accessEpoch: 1,
  });
  const c = controlled();
  c.resolve(sessionOf('A', 'A1'));
  const r = await resolveD08Player(c.auth, cred(staff), SECRET);
  assert.deepEqual(r, { kind: 'refused', code: 'web_owner_changed' });
  assert.equal(c.calls.length, 1);
});

test('null cookie: unauthenticated with no native call', async () => {
  const c = controlled();
  const r = await resolveD08Player(c.auth, cred(tag('A', 'A1'), null), SECRET);
  assert.deepEqual(r, { kind: 'refused', code: 'unauthenticated' });
  assert.equal(c.calls.length, 0);
});

test('native null session is 401; throw, malformed and bad secret are sanitized 503, no fallback', async () => {
  const cases = [
    [null, SECRET, 'unauthenticated'],
    [{ user: { id: 'A' }, session: { id: 'A1' } }, SECRET, 'web_unavailable'],
    [sessionOf('A', 'A1'), '', 'web_unavailable'],
  ];
  for (const [session, secret, code] of cases) {
    const c = controlled();
    c.resolve(session);
    const r = await resolveD08Player(c.auth, cred(tag('A', 'A1')), secret);
    assert.deepEqual(r, { kind: 'refused', code });
    assert.equal(c.calls.length, 1);
  }
  const c = controlled();
  c.reject(new Error('postgres://user:pw@host leaked'));
  const r = await resolveD08Player(c.auth, cred(tag('A', 'A1')), SECRET);
  assert.deepEqual(r, { kind: 'refused', code: 'web_unavailable' });
  assert.ok(!JSON.stringify(r).includes('postgres'));
  assert.equal(c.calls.length, 1);
});

const AUTHCFG = { origin: 'http://127.0.0.1:4100', cookiePrefix: 'dev-1' };
const FIX = JSON.stringify({
  version: 1,
  slotId: 'dev-1',
  alphaAccountId: 'alpha',
  betaAccountId: 'beta',
});
const goodEnv = () => ({
  NODE_ENV: 'development',
  OFFSCREEN_DEV_WATCHED_COMPILATION: '1',
  OFFSCREEN_DEV_SLOT: 'dev-1',
  OFFSCREEN_D08_API_FIXTURE: FIX,
  OFFSCREEN_D08_API_NAMESPACE: 'offscreen-dev-1',
  OFFSCREEN_D08_API_GAME_PORT: '4100',
});

test('binding: absent is null, valid is closed shape, invalid or partial refuses statically', () => {
  assert.equal(readD08Binding({}, AUTHCFG), null);
  assert.deepEqual(readD08Binding(goodEnv(), AUTHCFG), {
    slotId: 'dev-1',
    namespace: 'offscreen-dev-1',
    origin: 'http://127.0.0.1:4100',
    cookieName: 'dev-1.session_token',
    alphaAccountId: 'alpha',
    betaAccountId: 'beta',
  });
  const bad = {
    production: { NODE_ENV: 'production' },
    noWatch: { OFFSCREEN_DEV_WATCHED_COMPILATION: undefined },
    badSlot: { OFFSCREEN_DEV_SLOT: 'dev-0' },
    badNs: { OFFSCREEN_D08_API_NAMESPACE: 'offscreen-dev-2' },
    badPort: { OFFSCREEN_D08_API_GAME_PORT: '70000' },
    partial: { OFFSCREEN_D08_API_FIXTURE: undefined },
    nonCanonical: { OFFSCREEN_D08_API_FIXTURE: FIX.replace('{', '{ ') },
    extra: {
      OFFSCREEN_D08_API_FIXTURE: FIX.replace('}', ',"x":1}'),
    },
    same: {
      OFFSCREEN_D08_API_FIXTURE: JSON.stringify({
        version: 1,
        slotId: 'dev-1',
        alphaAccountId: 'alpha',
        betaAccountId: 'alpha',
      }),
    },
  };
  for (const [name, patch] of Object.entries(bad)) {
    assert.throws(
      () => readD08Binding({ ...goodEnv(), ...patch }, AUTHCFG),
      (e) => e.message === 'Invalid D08 API binding configuration',
      name,
    );
  }
  assert.throws(() =>
    readD08Binding(goodEnv(), { ...AUTHCFG, origin: 'http://127.0.0.1:1' }),
  );
  assert.throws(() =>
    readD08Binding(goodEnv(), { ...AUTHCFG, cookiePrefix: 'dev-2' }),
  );
});
