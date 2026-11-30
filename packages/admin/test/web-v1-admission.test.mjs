import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  adminAuditEvent,
  adminStaffPrincipal,
  adminStaffSession,
} from '@offscreen/admin/persistence/schema';
import {
  ADMIN_ABSOLUTE_TTL_MS,
  ADMIN_IDLE_TTL_MS,
  AdminSessionError,
  createAdminSessions,
  digestAdminToken,
} from '../dist/index.js';

const NOW = new Date('2026-01-01T12:00:00.000Z');
const TOKEN = 'synthetic-token';

/** Synthetic in-memory Database stub; the package adapter is untouched. */
function fakeDb({ principal, session }) {
  const log = [];
  const db = {
    insert(table) {
      return {
        values(values) {
          if (table === adminAuditEvent) {
            log.push(['audit', values.kind]);
            return Promise.resolve();
          }
          if (table === adminStaffSession) {
            log.push(['insert-session']);
            return { returning: async () => [{ id: 'new-admin-session' }] };
          }
          throw new Error('unexpected insert');
        },
      };
    },
    select() {
      return {
        from(table) {
          if (table === adminStaffPrincipal) {
            return { where: () => ({ limit: async () => (principal ? [principal] : []) }) };
          }
          return {
            innerJoin: () => ({
              where: () => ({ limit: async () => (session ? [{ session, principal }] : []) }),
            }),
            where: () => ({ limit: async () => (session ? [session] : []) }),
          };
        },
      };
    },
    update(table) {
      return {
        set(values) {
          return {
            where: async () => {
              log.push(['update', table === adminStaffSession ? 'session' : 'other', values]);
            },
          };
        },
      };
    },
  };
  return { database: { db }, log };
}

const updates = (log) => log.filter((e) => e[0] === 'update');

function rows(over = {}) {
  const principal = {
    id: 'p1',
    authUserId: 'u1',
    status: 'active',
    accessEpoch: 3,
  };
  const session = {
    id: 'as1',
    staffPrincipalId: 'p1',
    authSessionId: 's1',
    tokenDigest: digestAdminToken(TOKEN),
    accessEpochAtIssue: 3,
    revokedAt: null,
    expiresAt: new Date(NOW.getTime() + ADMIN_ABSOLUTE_TTL_MS),
    idleExpiresAt: new Date(NOW.getTime() + 60_000),
    ...over.session,
  };
  return { principal: { ...principal, ...over.principal }, session };
}
const input = (extra = {}) => ({
  token: TOKEN,
  authUserId: 'u1',
  authSessionId: 's1',
  now: NOW,
  ...extra,
});

test('admit runs after all checks, before any update, and sees pre-touch actor', async () => {
  const { database, log } = fakeDb(rows());
  const sessions = createAdminSessions(database);
  let seen;
  const { actor } = await sessions.resolve(
    input({
      admit(candidate) {
        assert.equal(updates(log).length, 0, 'no update before admit');
        seen = { ...candidate };
      },
    }),
  );
  assert.equal(seen.adminSessionId, 'as1');
  assert.equal(seen.accessEpoch, 3);
  assert.equal(seen.idleExpiresAt.getTime(), NOW.getTime() + 60_000);
  assert.equal(updates(log).length, 1);
  assert.equal(actor.idleExpiresAt.getTime(), NOW.getTime() + ADMIN_IDLE_TTL_MS);
});

test('throwing admit performs zero updates and propagates the original error', async () => {
  const { database, log } = fakeDb(rows());
  const boom = new Error('owner changed');
  await assert.rejects(
    createAdminSessions(database).resolve(input({ admit: () => { throw boom; } })),
    (e) => e === boom,
  );
  assert.equal(updates(log).length, 0);
});

test('admit is not called when an original check fails', async () => {
  const cases = [
    rows({ session: { authSessionId: 'other' } }),
    rows({ principal: { status: 'suspended' } }),
    rows({ principal: { accessEpoch: 4 } }),
    rows({ session: { expiresAt: new Date(NOW.getTime() - 1) } }),
    rows({ session: { idleExpiresAt: new Date(NOW.getTime() - 1) } }),
    { principal: rows().principal, session: null },
  ];
  for (const c of cases) {
    const { database, log } = fakeDb(c);
    let called = 0;
    await assert.rejects(
      createAdminSessions(database).resolve(input({ admit: () => { called += 1; } })),
      (e) => e instanceof AdminSessionError,
    );
    assert.equal(called, 0);
    assert.equal(updates(log).length, 0);
  }
});

test('touch policy: touch:false never updates; default touches 30m idle', async () => {
  const a = fakeDb(rows());
  const r1 = await createAdminSessions(a.database).resolve(input({ touch: false, admit: () => {} }));
  assert.equal(updates(a.log).length, 0);
  assert.equal(r1.actor.idleExpiresAt.getTime(), NOW.getTime() + 60_000);

  const b = fakeDb(rows());
  const r2 = await createAdminSessions(b.database).resolve(input());
  assert.equal(updates(b.log).length, 1);
  assert.equal(r2.actor.idleExpiresAt.getTime(), NOW.getTime() + ADMIN_IDLE_TTL_MS);
  assert.equal(r2.self.idleExpiresAt, r2.actor.idleExpiresAt.toISOString());
});

test('touch idle expiry is capped at the absolute expiry', async () => {
  const cap = new Date(NOW.getTime() + 10 * 60_000);
  const { database, log } = fakeDb(rows({ session: { expiresAt: cap } }));
  const { actor } = await createAdminSessions(database).resolve(input({ admit: () => {} }));
  assert.equal(actor.idleExpiresAt.getTime(), cap.getTime());
  assert.equal(updates(log)[0][2].idleExpiresAt.getTime(), cap.getTime());
});

test('resolve without admit keeps legacy behavior', async () => {
  const { database, log } = fakeDb(rows());
  const { actor, self } = await createAdminSessions(database).resolve(input());
  assert.equal(updates(log).length, 1);
  assert.equal(self.staffPrincipalId, 'p1');
  assert.equal(actor.staffPrincipalId, 'p1');
});

test('enter returns the actual actor; legacy token/self DTO unchanged', async () => {
  const { database, log } = fakeDb(rows());
  const out = await createAdminSessions(database).enter({
    authUserId: 'u1',
    authSessionId: 's1',
    authSessionCreatedAt: new Date(NOW.getTime() - 1000),
    now: NOW,
  });
  assert.deepEqual(Object.keys(out).sort(), ['actor', 'self', 'token']);
  assert.equal(typeof out.token, 'string');
  assert.equal(out.actor.adminSessionId, 'new-admin-session');
  assert.equal(out.actor.staffPrincipalId, 'p1');
  assert.equal(out.actor.authSessionId, 's1');
  assert.equal(out.actor.accessEpoch, 3);
  assert.equal(out.actor.sessionExpiresAt.getTime(), NOW.getTime() + ADMIN_ABSOLUTE_TTL_MS);
  assert.equal(out.actor.idleExpiresAt.getTime(), NOW.getTime() + ADMIN_IDLE_TTL_MS);
  assert.deepEqual(out.self, {
    version: 1,
    staffPrincipalId: 'p1',
    status: 'active',
    accessEpoch: 3,
    sessionExpiresAt: out.actor.sessionExpiresAt.toISOString(),
    idleExpiresAt: out.actor.idleExpiresAt.toISOString(),
    workspaceFamilies: [],
  });
  assert.ok(!JSON.stringify(out.self).includes('new-admin-session'));
  assert.equal(updates(log).length, 0);
});
