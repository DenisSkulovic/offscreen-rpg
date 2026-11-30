import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Subject } from 'rxjs';
import {
  IdentityController,
  IdentityService,
  LEGACY_IDENTITY,
  WEB_V1_AUTHORITY,
} from '../dist/src/modules/auth/identity.js';
import { derivePlayerOwnerTag } from '../dist/src/modules/auth/web-owner-tag.js';
import { attachWebV1Context } from '../dist/src/modules/auth/web-v1-context.js';
import { StoryPlayerIdentity } from '../dist/src/modules/stories/story-player-identity.js';
import { StorytellersController } from '../dist/src/modules/drafts/storytellers-controller.js';
import { StoriesEventsController } from '../dist/src/modules/stories/controllers/story-events.js';

const SECRET = 'unit-test-signing-secret-not-real';
const AUTHORITY = Object.freeze({ signingSecret: SECRET, localFixedIdentity: false });

function user(id = 'u1') {
  return { id, name: `Name ${id}`, email: `${id}@example.test` };
}
function sessionOf(userId = 'u1', sessionId = 's1') {
  return { user: user(userId), session: { id: sessionId, createdAt: new Date(0) } };
}
/** Fake native auth; `next` is a function returning the session (or null) per call. */
function fakeAuth(next) {
  const calls = [];
  return {
    calls,
    api: {
      async getSession(args) {
        calls.push(args);
        return next(calls.length);
      },
    },
  };
}
function ctx(headers, init = {}) {
  const written = [];
  const context = attachWebV1Context(headers, {
    purpose: 'player',
    mode: 'ordinary',
    setOwnerHeader: (v) => written.push(v),
    ...init,
  });
  return { context, written };
}
const tagFor = (userId, sessionId) =>
  derivePlayerOwnerTag(SECRET, { userId, sessionId });
const newHeaders = (extra = {}) => ({ cookie: 'better-auth.session_token=x', ...extra });

async function rejects(promise, check) {
  let error;
  try {
    await promise;
  } catch (e) {
    error = e;
  }
  assert.ok(error, 'expected rejection');
  check(error);
  return error;
}
const status = (e) => (typeof e.getStatus === 'function' ? e.getStatus() : undefined);

test('ordinary admission resolves native session once per request; safe DTO; tag header written', async () => {
  const auth = fakeAuth(() => sessionOf());
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const headers = newHeaders();
  const { context, written } = ctx(headers);
  const a = await svc.requireGuardedPlayer(headers);
  const b = await svc.requireGuardedPlayer(headers);
  assert.deepEqual(a, user());
  assert.deepEqual(b, user());
  assert.equal(auth.calls.length, 1);
  assert.deepEqual(written, [tagFor('u1', 's1')]);
  assert.equal(context.admittedTag(), tagFor('u1', 's1'));
});

test('native getSession is observational: disableRefresh and disableCookieCache', async () => {
  const auth = fakeAuth(() => sessionOf());
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const headers = newHeaders();
  ctx(headers);
  await svc.requireGuardedPlayer(headers);
  assert.equal(auth.calls[0].query.disableRefresh, true);
  assert.equal(auth.calls[0].query.disableCookieCache, true);
});

test('fresh recheck resolves natively again', async () => {
  const auth = fakeAuth(() => sessionOf());
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const headers = newHeaders();
  ctx(headers);
  await svc.requireGuardedPlayer(headers);
  await svc.requireGuardedPlayer(headers, true);
  assert.equal(auth.calls.length, 2);
  assert.equal(auth.calls[1].query.disableRefresh, true);
});

test('old tag + replacement session -> 409 web_owner_changed, zero domain callback, no header', async () => {
  const auth = fakeAuth(() => sessionOf('u1', 's2'));
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const headers = newHeaders();
  const { written } = ctx(headers, { expectedTag: tagFor('u1', 's1') });
  const storyIdentity = new StoryPlayerIdentity(svc, {});
  let domain = 0;
  await rejects(
    storyIdentity.requireStoryPlayer(headers).then(() => {
      domain += 1;
    }),
    (e) => {
      assert.equal(status(e), 409);
      assert.deepEqual(e.getResponse(), { code: 'web_owner_changed' });
    },
  );
  assert.equal(domain, 0);
  assert.deepEqual(written, []);
  assert.equal(auth.calls.length, 1);
});

test('same user relogin (new session id) is also an owner mismatch', async () => {
  const svc = new IdentityService(fakeAuth(() => sessionOf('u1', 'sNEW')), undefined, AUTHORITY);
  const headers = newHeaders();
  ctx(headers, { expectedTag: tagFor('u1', 'sOLD') });
  await rejects(svc.requireGuardedPlayer(headers), (e) => assert.equal(status(e), 409));
});

test('absent or empty signing authority -> sanitized 503, no secret leak, no native effect needed', async () => {
  for (const authority of [undefined, { signingSecret: '', localFixedIdentity: false }]) {
    const svc = new IdentityService(fakeAuth(() => sessionOf()), undefined, authority);
    const headers = newHeaders();
    ctx(headers);
    await rejects(svc.requireGuardedPlayer(headers), (e) => {
      assert.equal(status(e), 503);
      assert.ok(!String(e.message).includes(SECRET));
      assert.ok(!JSON.stringify(e.getResponse()).includes(SECRET));
    });
  }
});

test('no native session -> 401; malformed native session -> 503', async () => {
  const headers1 = newHeaders();
  ctx(headers1);
  await rejects(
    new IdentityService(fakeAuth(() => null), undefined, AUTHORITY).requireGuardedPlayer(headers1),
    (e) => assert.equal(status(e), 401),
  );
  const headers2 = newHeaders();
  ctx(headers2);
  await rejects(
    new IdentityService(fakeAuth(() => ({ user: user() })), undefined, AUTHORITY).requireGuardedPlayer(headers2),
    (e) => assert.equal(status(e), 503),
  );
});

test('bearer on v1 -> 401 before any native resolution or effect', async () => {
  const auth = fakeAuth(() => sessionOf());
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const headers = newHeaders({ authorization: 'Bearer abc' });
  const { written } = ctx(headers);
  await rejects(svc.requireGuardedPlayer(headers), (e) => assert.equal(status(e), 401));
  const sp = new StoryPlayerIdentity(svc, {});
  await rejects(sp.requireStoryPlayer(headers), (e) => assert.equal(status(e), 401));
  assert.equal(auth.calls.length, 0);
  assert.deepEqual(written, []);
});

test('localFixedIdentity: matching native user admitted; mismatch refuses; missing resolver 503; fixed DTO is not proof', async () => {
  const fixedAuthority = { signingSecret: SECRET, localFixedIdentity: true };
  const legacy = { async requireUser() { return user('u1'); } };

  const okHeaders = newHeaders();
  const { written } = ctx(okHeaders);
  const ok = await new IdentityService(fakeAuth(() => sessionOf('u1', 's9')), legacy, fixedAuthority)
    .requireGuardedPlayer(okHeaders);
  assert.deepEqual(ok, user('u1'));
  assert.deepEqual(written, [tagFor('u1', 's9')]);

  const badHeaders = newHeaders();
  const bad = ctx(badHeaders);
  await rejects(
    new IdentityService(fakeAuth(() => sessionOf('u2', 's9')), legacy, fixedAuthority).requireGuardedPlayer(badHeaders),
    (e) => assert.equal(status(e), 401),
  );
  assert.deepEqual(bad.written, []);

  const noResolverHeaders = newHeaders();
  ctx(noResolverHeaders);
  await rejects(
    new IdentityService(fakeAuth(() => sessionOf('u1')), undefined, fixedAuthority).requireGuardedPlayer(noResolverHeaders),
    (e) => assert.equal(status(e), 503),
  );

  // Fixed DTO never substitutes for a real session.
  const noSessionHeaders = newHeaders();
  ctx(noSessionHeaders);
  await rejects(
    new IdentityService(fakeAuth(() => null), legacy, fixedAuthority).requireGuardedPlayer(noSessionHeaders),
    (e) => assert.equal(status(e), 401),
  );
});

test('legacy: unversioned requireUser with LEGACY_IDENTITY returns fixed DTO without native call', async () => {
  assert.equal(typeof LEGACY_IDENTITY, 'symbol');
  assert.equal(typeof WEB_V1_AUTHORITY, 'symbol');
  const auth = fakeAuth(() => sessionOf('native'));
  const fixed = user('fixed');
  const svc = new IdentityService(auth, { async requireUser() { return fixed; } }, AUTHORITY);
  assert.deepEqual(await svc.requireUser(newHeaders()), fixed);
  assert.equal(auth.calls.length, 0);
});

test('legacy: direct new IdentityService(auth) uses native session, 401 when none', async () => {
  const auth = fakeAuth(() => sessionOf('u7'));
  assert.deepEqual(await new IdentityService(auth).requireUser(newHeaders()), user('u7'));
  await rejects(new IdentityService(fakeAuth(() => null)).requireUser(newHeaders()), (e) =>
    assert.equal(status(e), 401),
  );
  // Guarded admission without a context is refused (no accidental v1 path).
  await rejects(new IdentityService(auth, undefined, AUTHORITY).requireGuardedPlayer(newHeaders()), (e) =>
    assert.equal(status(e), 401),
  );
});

test('StoryPlayerIdentity: v1 context selects guarded admission; no context takes legacy branch', async () => {
  const auth = fakeAuth(() => sessionOf('u1', 's1'));
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const sp = new StoryPlayerIdentity(svc, {});

  const v1Headers = newHeaders();
  const { written } = ctx(v1Headers);
  assert.deepEqual(await sp.requireStoryPlayer(v1Headers), user());
  assert.deepEqual(written, [tagFor('u1', 's1')]);
  assert.equal(auth.calls[0].query.disableCookieCache, true);

  // Legacy: no context, no authority needed, native call without observational flags.
  const legacyAuth = fakeAuth(() => sessionOf('u3'));
  const legacySp = new StoryPlayerIdentity(new IdentityService(legacyAuth), {});
  assert.deepEqual(await legacySp.requireStoryPlayer(newHeaders()), user('u3'));
  assert.equal(legacyAuth.calls[0].query?.disableCookieCache, undefined);
});

test('StorytellersController: v1 requires auth; no context stays static and unauthenticated', async () => {
  const auth = fakeAuth(() => null);
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const controller = new StorytellersController(svc);

  const legacyReq = { headers: {} };
  const legacy = await controller.list(legacyReq);
  assert.ok(Array.isArray(legacy.items));
  assert.equal(auth.calls.length, 0);

  const v1Headers = newHeaders();
  ctx(v1Headers);
  await rejects(controller.list({ headers: v1Headers }), (e) => assert.equal(status(e), 401));

  const okAuth = fakeAuth(() => sessionOf());
  const okHeaders = newHeaders();
  ctx(okHeaders);
  const ok = await new StorytellersController(new IdentityService(okAuth, undefined, AUTHORITY)).list({
    headers: okHeaders,
  });
  assert.deepEqual(ok.items, legacy.items);
  assert.equal(okAuth.calls.length, 1);
});

async function openStream(sessionFor, mutateAfter) {
  let captured;
  const hub = {
    subscribe(args) {
      captured = args;
      return new Subject();
    },
  };
  let reads = 0;
  const seam = { async read() { reads += 1; return {}; } };
  let n = 0;
  const auth = fakeAuth(() => sessionFor(++n));
  const svc = new IdentityService(auth, undefined, AUTHORITY);
  const sp = new StoryPlayerIdentity(svc, {});
  const controller = new StoriesEventsController(sp, hub, seam, svc);
  const headers = newHeaders();
  ctx(headers);
  await controller.storyUpdates({ headers }, 'story1');
  assert.ok(captured, 'subscribed');
  mutateAfter?.(headers);
  return { still: captured.stillAuthorized, auth, headers, reads: () => reads };
}

test('story stream stillAuthorized: same session true; fresh native proof each call', async () => {
  const s = await openStream(() => sessionOf('u1', 's1'));
  assert.equal(s.auth.calls.length, 1); // initial admission
  assert.equal(await s.still(), true);
  assert.equal(await s.still(), true);
  assert.equal(s.auth.calls.length, 3);
  assert.equal(s.auth.calls[2].query.disableRefresh, true);
});

test('story stream stillAuthorized false for replaced session, different user, revoked session, bearer', async () => {
  const replaced = await openStream((n) => sessionOf('u1', n === 1 ? 's1' : 's2'));
  assert.equal(await replaced.still(), false);
  const other = await openStream((n) => sessionOf(n === 1 ? 'u1' : 'u2', 's1'));
  assert.equal(await other.still(), false);
  const revoked = await openStream((n) => (n === 1 ? sessionOf() : null));
  assert.equal(await revoked.still(), false);
  const bearer = await openStream(() => sessionOf(), (h) => {
    h.authorization = 'Bearer late';
  });
  assert.equal(await bearer.still(), false);
});

test('story stream: initial wrong-tag guard refuses before seam read or subscribe', async () => {
  let subscribed = 0;
  let reads = 0;
  const svc = new IdentityService(fakeAuth(() => sessionOf('u1', 's2')), undefined, AUTHORITY);
  const controller = new StoriesEventsController(
    new StoryPlayerIdentity(svc, {}),
    { subscribe() { subscribed += 1; return new Subject(); } },
    { async read() { reads += 1; } },
    svc,
  );
  const headers = newHeaders();
  ctx(headers, { expectedTag: tagFor('u1', 's1') });
  await rejects(controller.storyUpdates({ headers }, 'story1'), (e) => assert.equal(status(e), 409));
  assert.equal(subscribed, 0);
  assert.equal(reads, 0);
});

// ---- public requireUser / IdentityController.me dispatch (v1 context -> guarded admission)

const entries = {
  requireUser: (svc, headers) => svc.requireUser(headers),
  'IdentityController.me': (svc, headers) =>
    new IdentityController(svc).me({ headers }),
};

for (const [name, enter] of Object.entries(entries)) {
  test(`${name}: v1 context bootstraps through guarded admission, writes tag, keeps both observational flags`, async () => {
    const auth = fakeAuth(() => sessionOf('u1', 's1'));
    const svc = new IdentityService(auth, undefined, AUTHORITY);
    const headers = newHeaders();
    const { context, written } = ctx(headers);
    assert.deepEqual(await enter(svc, headers), user('u1'));
    assert.deepEqual(written, [tagFor('u1', 's1')]);
    assert.equal(context.admittedTag(), tagFor('u1', 's1'));
    assert.equal(auth.calls.length, 1);
    assert.equal(auth.calls[0].query.disableRefresh, true);
    assert.equal(auth.calls[0].query.disableCookieCache, true);
  });

  test(`${name}: same-user replacement session and different user refuse with 409, zero callback, no tag`, async () => {
    for (const [userId, sessionId] of [['u1', 's2'], ['u2', 's1']]) {
      const svc = new IdentityService(fakeAuth(() => sessionOf(userId, sessionId)), undefined, AUTHORITY);
      const headers = newHeaders();
      const { written } = ctx(headers, { expectedTag: tagFor('u1', 's1') });
      let downstream = 0;
      await rejects(
        enter(svc, headers).then(() => {
          downstream += 1;
        }),
        (e) => {
          assert.equal(status(e), 409);
          assert.deepEqual(e.getResponse(), { code: 'web_owner_changed' });
        },
      );
      assert.equal(downstream, 0);
      assert.deepEqual(written, []);
    }
  });

  test(`${name}: absent native session on v1 -> 401 without tag`, async () => {
    const svc = new IdentityService(fakeAuth(() => null), undefined, AUTHORITY);
    const headers = newHeaders();
    const { written } = ctx(headers);
    await rejects(enter(svc, headers), (e) => assert.equal(status(e), 401));
    assert.deepEqual(written, []);
  });

  test(`${name}: v1 with fixed identity admits only the matching native user; mismatch refuses`, async () => {
    const fixedAuthority = { signingSecret: SECRET, localFixedIdentity: true };
    const legacy = { async requireUser() { return user('u1'); } };

    const okHeaders = newHeaders();
    const ok = ctx(okHeaders);
    assert.deepEqual(
      await enter(new IdentityService(fakeAuth(() => sessionOf('u1', 's9')), legacy, fixedAuthority), okHeaders),
      user('u1'),
    );
    assert.deepEqual(ok.written, [tagFor('u1', 's9')]);

    const badHeaders = newHeaders();
    const bad = ctx(badHeaders);
    await rejects(
      enter(new IdentityService(fakeAuth(() => sessionOf('u2', 's9')), legacy, fixedAuthority), badHeaders),
      (e) => assert.equal(status(e), 401),
    );
    assert.deepEqual(bad.written, []);
  });

  test(`${name}: v1 with a legacy resolver and no fixed flag still takes native guarded proof, not the legacy DTO`, async () => {
    const auth = fakeAuth(() => sessionOf('native', 's1'));
    const legacy = { async requireUser() { return user('fixed'); } };
    const svc = new IdentityService(auth, legacy, AUTHORITY);
    const headers = newHeaders();
    const { written } = ctx(headers);
    assert.deepEqual(await enter(svc, headers), user('native'));
    assert.deepEqual(written, [tagFor('native', 's1')]);
  });

  test(`${name}: unversioned requests keep both legacy branches`, async () => {
    const auth = fakeAuth(() => sessionOf('native'));
    const fixed = user('fixed');
    const withLegacy = new IdentityService(auth, { async requireUser() { return fixed; } }, AUTHORITY);
    assert.deepEqual(await enter(withLegacy, newHeaders()), fixed);
    assert.equal(auth.calls.length, 0);

    const nativeAuth = fakeAuth(() => sessionOf('u7'));
    assert.deepEqual(await enter(new IdentityService(nativeAuth), newHeaders()), user('u7'));
    assert.equal(nativeAuth.calls[0].query?.disableCookieCache, undefined);
    await rejects(enter(new IdentityService(fakeAuth(() => null)), newHeaders()), (e) =>
      assert.equal(status(e), 401),
    );
  });
}
