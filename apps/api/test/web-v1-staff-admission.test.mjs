import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  AdminSessionError,
  serializeAdminCookie,
  selectAdminCookieMode,
} from '@offscreen/admin';
import { IdentityService } from '../dist/src/modules/auth/identity.js';
import {
  derivePlayerOwnerTag,
  deriveStaffOwnerTag,
} from '../dist/src/modules/auth/web-owner-tag.js';
import { attachWebV1Context } from '../dist/src/modules/auth/web-v1-context.js';
import { AdminActorService } from '../dist/src/modules/admin/admin-actor-service.js';
import { AdminSessionController } from '../dist/src/modules/admin/controllers/admin-session.js';

const SECRET = 'unit-test-signing-secret-not-real';
const AUTHORITY = Object.freeze({ signingSecret: SECRET, localFixedIdentity: false });
const ORIGIN = 'http://localhost:3000';
const MODE = selectAdminCookieMode(ORIGIN);
const TOKEN = 'synthetic-admin-token';
const COOKIE = serializeAdminCookie(TOKEN, MODE, new Date(Date.now() + 3600_000)).split(';')[0];
const ADMIN_SESSION_ID = 'admin-session-RAW-1';

const baseActor = () => ({
  staffPrincipalId: '3f2b8c1e-5d4a-4e7b-9c6d-1a2b3c4d5e6f',
  adminSessionId: ADMIN_SESSION_ID,
  authUserId: 'u1',
  authSessionId: 's1',
  accessEpoch: 3,
  status: 'active',
  sessionExpiresAt: new Date('2030-01-01T08:00:00Z'),
  idleExpiresAt: new Date('2030-01-01T00:30:00Z'),
});
const staffTag = (actor) => deriveStaffOwnerTag(SECRET, {
  authUserId: actor.authUserId,
  authSessionId: actor.authSessionId,
  adminSessionId: actor.adminSessionId,
  staffPrincipalId: actor.staffPrincipalId,
  accessEpoch: actor.accessEpoch,
});
const playerTag = (userId, sessionId) => derivePlayerOwnerTag(SECRET, { userId, sessionId });

function selfOf(actor) {
  return {
    version: 1,
    staffPrincipalId: actor.staffPrincipalId,
    status: actor.status,
    accessEpoch: actor.accessEpoch,
    sessionExpiresAt: actor.sessionExpiresAt.toISOString(),
    idleExpiresAt: actor.idleExpiresAt.toISOString(),
    workspaceFamilies: [],
  };
}

/** Rig: all in-memory fakes; `log` is the ordered effect record. */
function rig({ nativeUser = 'u1', nativeSession = 's1', createdAt = new Date(), authority = AUTHORITY, legacy, actor = baseActor(), enterActor, enterFails } = {}) {
  authority = authority === null ? undefined : authority;
  const log = [];
  const native = { user: nativeUser, session: nativeSession, createdAt };
  const auth = {
    api: {
      async getSession() {
        log.push('native');
        if (!native.user) return null;
        return {
          user: { id: native.user, name: `N ${native.user}`, email: `${native.user}@example.test` },
          session: { id: native.session, createdAt: native.createdAt },
        };
      },
    },
  };
  const sessions = {
    async enter(input) {
      log.push(['enter', input]);
      if (enterFails) throw enterFails;
      const a = enterActor ?? { ...baseActor(), adminSessionId: 'admin-session-RAW-NEW', authUserId: input.authUserId, authSessionId: input.authSessionId };
      return { token: 'new-token', self: selfOf(a), actor: a };
    },
    async resolve(input) {
      log.push(['resolve', { touch: input.touch, hasAdmit: typeof input.admit === 'function' }]);
      if (input.token !== TOKEN || input.authSessionId !== actor.authSessionId || input.authUserId !== actor.authUserId) {
        throw new AdminSessionError('staff_session_required');
      }
      input.admit?.(actor);
      if (input.touch !== false) log.push('touch');
      return { actor, self: selfOf(actor) };
    },
    async exit(input) {
      log.push(['exit', input]);
      if (rig.exitFails) throw rig.exitFails;
    },
  };
  const access = {
    async workspaceFamilies() { log.push('families'); return []; },
    async requireCapability(a, input) { log.push(['capability', input.capability]); return { decisionId: 'd1' }; },
    async listAssignments() { return []; },
  };
  const identity = new IdentityService(auth, legacy, authority);
  const actors = new AdminActorService(auth, sessions, access, ORIGIN, 'local', authority, identity);
  const controller = new AdminSessionController(actors, sessions, access);
  return { log, actors, controller, sessions, access, native, actor };
}
rig.exitFails = undefined;

function request(init, { cookie = COOKIE } = {}) {
  const written = [];
  const headers = { cookie: `${cookie}; better-auth.session_token=x` };
  const req = { headers };
  const context = init
    ? attachWebV1Context(headers, { setOwnerHeader: (v) => written.push(v), ...init })
    : undefined;
  return { req, written, context };
}
function response() {
  const headers = {};
  return { headers, setHeader: (k, v) => { headers[k] = v; } };
}
const count = (log, name) => log.filter((e) => e === name || (Array.isArray(e) && e[0] === name)).length;
const status = (e) => (typeof e.getStatus === 'function' ? e.getStatus() : undefined);
async function fails(promise) {
  try { await promise; } catch (e) { return e; }
  assert.fail('expected rejection');
}
const noRaw = (value) => {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  assert.ok(!text.includes('admin-session-RAW'), 'no raw admin session id');
};

const staffInit = (actor = baseActor(), mode = 'ordinary') => ({ purpose: 'staff', mode, expectedTag: staffTag(actor) });

test('ordinary staff: one actual resolve shared by me, requireCapability x2 and staffAccess; capability checks still run each time', async () => {
  const r = rig();
  const { req, written } = request(staffInit());
  const me = await r.controller.me(req);
  const cap1 = await r.actors.requireCapability(req, { capability: 'staff.access.inspect', environment: 'local' });
  const cap2 = await r.actors.requireCapability(req, { capability: 'staff.access.inspect', environment: 'local' });
  await r.controller.staffAccess(req, '4a3b8c1e-5d4a-4e7b-9c6d-1a2b3c4d5e70');
  assert.equal(count(r.log, 'resolve'), 1);
  assert.equal(count(r.log, 'native'), 1);
  assert.equal(count(r.log, 'touch'), 1);
  assert.equal(count(r.log, 'capability'), 3);
  assert.strictEqual(cap1.actor, cap2.actor);
  assert.strictEqual(cap1.actor, r.actor);
  assert.equal(me.staffPrincipalId, baseActor().staffPrincipalId);
  assert.deepEqual(written, [staffTag(r.actor)]);
});

test('wrong staff tag (re-entry, different admin session, epoch change) -> 409 before touch/capability/families', async () => {
  const stale = [
    { ...baseActor(), adminSessionId: 'admin-session-RAW-OLD' },
    { ...baseActor(), accessEpoch: 2 },
    { ...baseActor(), authSessionId: 's0' },
  ];
  for (const old of stale) {
    const r = rig();
    const { req, written } = request(staffInit(old));
    const e = await fails(r.actors.requireCapability(req, { capability: 'staff.access.inspect', environment: 'local' }));
    assert.equal(status(e), 409);
    assert.deepEqual(e.getResponse(), { code: 'web_owner_changed' });
    noRaw(e.getResponse());
    assert.equal(count(r.log, 'touch'), 0);
    assert.equal(count(r.log, 'capability'), 0);
    assert.equal(count(r.log, 'families'), 0);
    assert.equal(count(r.log, 'exit'), 0);
    assert.deepEqual(written, []);
  }
});

test('base-auth mismatch: different native session refuses without touch; player-purpose tag is an owner mismatch', async () => {
  const r = rig({ nativeSession: 's2' });
  const { req, written } = request(staffInit());
  const e = await fails(r.controller.me(req));
  assert.equal(status(e), 403);
  assert.equal(count(r.log, 'touch'), 0);
  assert.deepEqual(written, []);

  const r2 = rig();
  const q = request({ purpose: 'player', mode: 'ordinary', expectedTag: playerTag('u1', 's1') });
  const e2 = await fails(r2.controller.me(q.req));
  assert.equal(status(e2), 409);
  assert.equal(count(r2.log, 'touch'), 0);
});

test('absent WEB_V1_AUTHORITY -> sanitized 503 before any native or session effect', async () => {
  const r = rig({ authority: null });
  const { req } = request(staffInit());
  const e = await fails(r.controller.me(req));
  assert.equal(status(e), 503);
  assert.ok(!String(e.message).includes(SECRET));
  assert.equal(count(r.log, 'resolve'), 0);
  assert.equal(count(r.log, 'touch'), 0);
  const e2 = await fails(rig({ authority: null }).controller.enter(request({ purpose: 'player', mode: 'staff-enter' }).req, response()));
  assert.equal(status(e2), 503);
});

test('bootstrap resolves without touch; invalid-staff errors stay typed', async () => {
  const r = rig();
  const { req } = request({ purpose: 'staff', mode: 'bootstrap' });
  await r.controller.me(req);
  assert.equal(count(r.log, 'touch'), 0);
  assert.deepEqual(r.log.find((e) => Array.isArray(e) && e[0] === 'resolve')[1], { touch: false, hasAdmit: true });
});

test('staff enter: player proof incl. native createdAt, actual returned actor tags response, DTO safe, cookie set', async () => {
  const created = new Date(Date.now() - 1000);
  const r = rig({ createdAt: created });
  const { req, written } = request({ purpose: 'player', mode: 'staff-enter', expectedTag: playerTag('u1', 's1') });
  const res = response();
  const dto = await r.controller.enter(req, res);
  const entered = r.log.find((e) => Array.isArray(e) && e[0] === 'enter')[1];
  assert.deepEqual(entered, { authUserId: 'u1', authSessionId: 's1', authSessionCreatedAt: created });
  assert.equal(count(r.log, 'resolve'), 0, 'no re-resolve after enter');
  assert.equal(count(r.log, 'native'), 1);
  const newActor = { ...baseActor(), adminSessionId: 'admin-session-RAW-NEW' };
  assert.deepEqual(written, [staffTag(newActor)]);
  assert.deepEqual(dto, { ...selfOf(newActor), workspaceFamilies: [] });
  noRaw(dto);
  assert.ok(!('actor' in dto) && !('token' in dto));
  assert.ok(res.headers['Set-Cookie'].includes('new-token'));
});

test('staff enter refusals happen before any enter effect: createdAt invalid, player tag mismatch, fixed-identity user mismatch', async () => {
  const cases = [
    [{ createdAt: null }, { expected: playerTag('u1', 's1') }, 403],
    [{ createdAt: new Date() }, { expected: playerTag('u1', 'sOLD') }, 409],
    [
      { authority: { signingSecret: SECRET, localFixedIdentity: true }, legacy: { async requireUser() { return { id: 'other', name: 'x', email: 'x@e.test' }; } } },
      { expected: playerTag('u1', 's1') },
      401,
    ],
  ];
  for (const [opts, { expected }, code] of cases) {
    const r = rig(opts);
    const { req, written } = request({ purpose: 'player', mode: 'staff-enter', expectedTag: expected });
    const res = response();
    const e = await fails(r.controller.enter(req, res));
    assert.equal(status(e), code);
    assert.equal(count(r.log, 'enter'), 0);
    assert.equal(count(r.log, 'families'), 0);
    assert.deepEqual(written, []);
    assert.equal(res.headers['Set-Cookie'], undefined);
  }
});

test('fixed-identity match uses the admitted native proof (createdAt, session id), not the fixed DTO', async () => {
  const created = new Date(Date.now() - 500);
  const legacy = { async requireUser() { return { id: 'u1', name: 'x', email: 'x@e.test' }; } };
  const r = rig({ createdAt: created, legacy, authority: { signingSecret: SECRET, localFixedIdentity: true } });
  const { req } = request({ purpose: 'player', mode: 'staff-enter', expectedTag: playerTag('u1', 's1') });
  await r.controller.enter(req, response());
  const entered = r.log.find((e) => Array.isArray(e) && e[0] === 'enter')[1];
  assert.equal(entered.authSessionId, 's1');
  assert.equal(entered.authSessionCreatedAt, created);
});

test('staff enter failure surfaces typed error with no cookie and no owner header', async () => {
  const r = rig({ enterFails: new AdminSessionError('not_authorized') });
  const { req, written } = request({ purpose: 'player', mode: 'staff-enter', expectedTag: playerTag('u1', 's1') });
  const res = response();
  const e = await fails(r.controller.enter(req, res));
  assert.ok(status(e) >= 400);
  assert.deepEqual(written, []);
  assert.equal(res.headers['Set-Cookie'], undefined);
});

test('staff exit: admitted token/proof, touch:false, cookie cleared only after success, tag from admitted actor', async () => {
  const r = rig();
  const { req, written } = request(staffInit(baseActor(), 'staff-exit'));
  const res = response();
  const out = await r.controller.exit(req, res);
  assert.deepEqual(out, { version: 1, closed: true });
  assert.equal(count(r.log, 'touch'), 0);
  const resolveCall = r.log.find((e) => Array.isArray(e) && e[0] === 'resolve')[1];
  assert.equal(resolveCall.touch, false);
  const exited = r.log.find((e) => Array.isArray(e) && e[0] === 'exit')[1];
  assert.deepEqual(exited, { token: TOKEN, authUserId: 'u1', authSessionId: 's1' });
  assert.ok(res.headers['Set-Cookie']);
  assert.ok(!res.headers['Set-Cookie'].includes(TOKEN));
  assert.deepEqual(written, [staffTag(baseActor())]);
});

test('staff exit: exit failure or wrong tag -> no cookie clear, no catch-and-clear, no header', async () => {
  rig.exitFails = new AdminSessionError('unavailable');
  try {
    const r = rig();
    const { req, written } = request(staffInit(baseActor(), 'staff-exit'));
    const res = response();
    const e = await fails(r.controller.exit(req, res));
    assert.ok(status(e) >= 400);
    assert.equal(res.headers['Set-Cookie'], undefined);
    assert.deepEqual(written, []);
  } finally {
    rig.exitFails = undefined;
  }
  const r2 = rig();
  const { req, written } = request(staffInit({ ...baseActor(), accessEpoch: 9 }, 'staff-exit'));
  const res2 = response();
  const e2 = await fails(r2.controller.exit(req, res2));
  assert.equal(status(e2), 409);
  assert.equal(count(r2.log, 'exit'), 0);
  assert.equal(count(r2.log, 'touch'), 0);
  assert.equal(res2.headers['Set-Cookie'], undefined);
  assert.deepEqual(written, []);

  // stale base auth on exit: no catch-and-clear either
  const r3 = rig({ nativeUser: null });
  const res3 = response();
  const e3 = await fails(r3.controller.exit(request(staffInit(baseActor(), 'staff-exit')).req, res3));
  assert.equal(status(e3), 401);
  assert.equal(res3.headers['Set-Cookie'], undefined);
});

test('legacy paths unchanged without context: resolve has no admit, exit idempotently clears even with stale auth', async () => {
  const r = rig();
  const { req } = request(undefined);
  await r.controller.me(req);
  const call = r.log.find((e) => Array.isArray(e) && e[0] === 'resolve')[1];
  assert.equal(call.hasAdmit, false);
  assert.equal(count(r.log, 'touch'), 1);

  const legacyEnter = rig();
  const res = response();
  const dto = await legacyEnter.controller.enter(request(undefined).req, res);
  assert.equal(dto.version, 1);
  assert.ok(res.headers['Set-Cookie']);

  const noAuth = rig({ nativeUser: null });
  const res2 = response();
  assert.deepEqual(await noAuth.controller.exit(request(undefined).req, res2), { version: 1, closed: true });
  assert.ok(res2.headers['Set-Cookie']);
  assert.equal(count(noAuth.log, 'exit'), 0);
});
