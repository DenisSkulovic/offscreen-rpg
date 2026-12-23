import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAdminServices } from '@offscreen/admin';
import { createAuthnServices, deriveOwnerTag } from '@offscreen/authn';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createApp } from '../../dist/src/app.js';
import { inMemory, settle } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '11111111-1111-4111-8111-111111111111';
const COMMAND = '22222222-2222-4222-8222-222222222222';
const ALLOWANCE = `accounts/user-1/usage/allowance/${COMMAND}`;
const BODY = {
  mode: 'live',
  accountId: ID,
  expectedVersion: null,
  limitMicrousd: '1000000',
  reason: 'local development',
};
const AFTER = { source: 'src', provider: null, item: null };
const SPENDING = `accounts/user-1/usage/spending?mode=live&after=${encodeURIComponent(JSON.stringify(AFTER))}`;
const ROUTES = [
  ['GET', 'me'],
  ['GET', 'accounts'],
  ['GET', 'accounts/user-1'],
  ['GET', 'accounts/user-1/usage'],
  ['GET', SPENDING],
  ['PUT', ALLOWANCE],
];

const grant = (action, resourceUserId) => ({
  designationId: ID,
  actorUserId: 'user-1',
  action,
  resourceUserId,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: '2999-01-01T00:00:00.000Z',
});
const GRANTS = [
  grant('control.enter', null),
  grant('account.summary.read', 'user-1'),
  grant('account.usage.read', 'user-1'),
  grant('account.allowance.set', 'user-1'),
];

/** The real app and guards; `sessions` replaces the signed-in session lookup by lookup. */
async function withApp({ admin, events = [] }, run) {
  const database = {
    db: scriptedDatabase().db,
    close: async () => void events.push('runtime pool closed'),
  };
  const { auth, sessions: identity } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'admin-routes-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const sessions = [];
  const signedIn = {
    user: { id: 'user-1', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's-1' },
  };
  auth.api.getSession = async () => {
    const next = sessions.length > 0 ? sessions.shift() : signedIn;
    if (next instanceof Error) throw next;
    return next;
  };
  const app = await createApp(database, { auth, sessions: identity }, ORIGIN, {
    admin,
    onShutdown: async () => void events.push('telemetry flushed'),
  });
  const { fetch, url } = await inMemory(app);
  const owner = deriveOwnerTag(auth.ownerTagKey, 'user-1', 's-1');
  const call = async (method, path, { body, headers } = {}) => {
    const response = await fetch(`${url}/api/admin/${path}`, {
      method,
      headers: {
        cookie: 'x.session_token=1',
        origin: ORIGIN,
        'x-offscreen-owner': owner,
        'content-type': 'application/json',
        ...headers,
      },
      ...(method === 'PUT' && { body: JSON.stringify(body ?? BODY) }),
    });
    return {
      status: response.status,
      cache: response.headers.get('cache-control'),
      requestId: response.headers.get('x-request-id'),
      body: await response.json(),
    };
  };
  try {
    await run({ app, call, sessions, signedIn });
  } finally {
    await app.close();
  }
}

const fakeAdmin = (operations) => ({
  operations: {
    stopAdmission: () => {
      void 0;
    },
    settled: async () => {
      void 0;
    },
    ...operations,
  },
  close: async () => {
    void 0;
  },
});

/**
 * The real staff operations over fake storage. Usage is not reachable: any use of
 * its login fails, so these tests stop before a change could be saved. Answers after
 * Usage wrote are proven in packages/domain/admin/test/integration.
 */
function realAdmin({ events = [], auditFails = false, lookup } = {}) {
  const { db } = scriptedDatabase([
    {
      statement: 'from "user"',
      values: ['user-1'],
      optional: lookup === undefined,
      answer: async () => {
        await lookup;
        return [{ id: 'user-1', name: 'Ada', createdAt: new Date(0) }];
      },
    },
    {
      statement: 'insert into "admin"."access_audit"',
      optional: !auditFails,
      answer: () => {
        if (auditFails) return new Error('postgres://leaked');
        events.push('audit saved');
        return [];
      },
    },
  ]);
  const usageDb = new Proxy(
    {},
    {
      get: () => async () => {
        events.push('usage');
        throw Object.assign(new Error('postgres://leaked'), { code: '08006' });
      },
    },
  );
  return {
    operations: createAdminServices({
      db,
      usageDb,
      environment: ENVIRONMENT,
      grants: GRANTS,
    }),
    close: async () => void events.push('admin pool closed'),
  };
}

test('API-3 without the local admin registration no admin route exists', async () => {
  await withApp({}, async ({ call }) => {
    for (const [method, path] of ROUTES) {
      const response = await call(method, path);
      assert.deepEqual(
        [response.status, response.body.code],
        [404, 'not_available'],
        path,
      );
    }
  });
});

test('API-11 API-18 API-23 every route needs a session and the owner tag; the write needs the origin', async () => {
  const admin = fakeAdmin({});
  await withApp({ admin }, async ({ call, sessions }) => {
    for (const [method, path] of ROUTES) {
      sessions.push(null);
      assert.equal((await call(method, path)).status, 401, path);
      const stale = await call(method, path, {
        headers: { 'x-offscreen-owner': 'A'.repeat(43) },
      });
      assert.ok([400, 409].includes(stale.status), path);
      const missing = await call(method, path, {
        headers: { 'x-offscreen-owner': '' },
      });
      assert.ok([400, 428].includes(missing.status), path);
    }
    const foreign = await call('PUT', ALLOWANCE, {
      headers: { origin: 'http://evil.example' },
    });
    assert.deepEqual(
      [foreign.status, foreign.body.code],
      [403, 'invalid_origin'],
    );
  });
});

test('API-14 API-20 the routes pass the session user and validated input to the operations', async () => {
  const seen = [];
  const record =
    (name) =>
    async (caller, ...rest) => {
      seen.push([name, caller.actorId, ...rest]);
      return { ok: true, value: { name } };
    };
  const admin = fakeAdmin({
    me: record('me'),
    listAccounts: record('listAccounts'),
    readAccount: record('readAccount'),
    readUsage: record('readUsage'),
    readSpending: record('readSpending'),
    setAllowance: record('setAllowance'),
  });
  await withApp({ admin }, async ({ call }) => {
    for (const [method, path] of ROUTES) {
      const response = await call(method, path);
      assert.equal(response.status, 200, path);
      assert.equal(response.cache, 'no-store');
    }
    assert.deepEqual(seen, [
      ['me', 'user-1'],
      ['listAccounts', 'user-1'],
      ['readAccount', 'user-1', 'user-1'],
      ['readUsage', 'user-1', 'user-1'],
      ['readSpending', 'user-1', 'user-1', { mode: 'live', after: AFTER }],
      [
        'setAllowance',
        'user-1',
        { ...BODY, targetUserId: 'user-1', commandId: COMMAND },
      ],
    ]);

    const invalid = [
      [ALLOWANCE, { ...BODY, actorId: 'someone' }],
      [ALLOWANCE, { ...BODY, limitMicrousd: '1.5' }],
      [ALLOWANCE, { ...BODY, reason: ' ' }],
      ['accounts/user-1/usage/allowance/not-a-uuid', BODY],
    ];
    for (const [path, body] of invalid) {
      const response = await call('PUT', path, { body });
      assert.deepEqual(
        [response.status, response.body.code],
        [400, 'invalid_request'],
      );
    }
    assert.equal(seen.length, ROUTES.length);
  });
});

test('API-14 API-20 the freeze routes pass the session user, target, command id and body', async () => {
  const seen = [];
  const record =
    (name) =>
    async (caller, ...rest) => {
      seen.push([name, caller.actorId, ...rest]);
      return { ok: true, value: {} };
    };
  const admin = fakeAdmin({
    setFreeze: record('setFreeze'),
    setPlatformFreeze: record('setPlatformFreeze'),
  });
  const change = {
    frozen: true,
    expectedVersion: null,
    reason: 'local development',
  };
  await withApp({ admin }, async ({ call }) => {
    for (const [path, body] of [
      [`accounts/user-2/usage/freeze/${COMMAND}`, { ...change, accountId: ID }],
      [`freeze/${COMMAND}`, change],
    ]) {
      assert.equal((await call('PUT', path, { body })).status, 200, path);
    }
    assert.deepEqual(seen, [
      [
        'setFreeze',
        'user-1',
        {
          ...change,
          accountId: ID,
          targetUserId: 'user-2',
          commandId: COMMAND,
        },
      ],
      ['setPlatformFreeze', 'user-1', { ...change, commandId: COMMAND }],
    ]);
  });
});

test('API-41 each refusal code has its HTTP status', async () => {
  let code;
  const admin = fakeAdmin({
    setAllowance: async () => ({ ok: false, code }),
  });
  await withApp({ admin }, async ({ call }) => {
    for (const [expected, status] of [
      ['invalid_request', 400],
      ['unauthenticated', 401],
      ['forbidden', 403],
      ['not_available', 404],
      ['web_owner_changed', 409],
      ['allowance_revision_mismatch', 409],
      ['allowance_command_conflict', 409],
      ['allowance_unavailable', 409],
      ['unavailable', 503],
      ['outcome_unknown', 503],
    ]) {
      code = expected;
      const response = await call('PUT', ALLOWANCE);
      assert.deepEqual(
        [response.status, response.body],
        [
          status,
          {
            type: 'about:blank',
            title: response.body.title,
            status,
            code: expected,
            requestId: response.requestId,
          },
        ],
      );
    }
  });
});

test('API-25 the session is looked up again before a response is released', async () => {
  const { APIError } = await import('@offscreen/authn');
  const storageFailure = APIError.from('INTERNAL_SERVER_ERROR', {
    code: 'FAILED_TO_GET_SESSION',
    message: 'postgres://leaked',
  });
  await withApp(
    { admin: realAdmin() },
    async ({ call, sessions, signedIn }) => {
      assert.deepEqual((await call('GET', 'me')).body.environment, ENVIRONMENT);
      for (const [second, status, code] of [
        [{ ...signedIn, session: { id: 's-2' } }, 409, 'web_owner_changed'],
        [null, 401, 'unauthenticated'],
        [storageFailure, 503, 'unavailable'],
      ]) {
        sessions.push(signedIn, second);
        const response = await call('GET', 'me');
        assert.deepEqual([response.status, response.body.code], [status, code]);
      }
    },
  );
});

test('API-25 API-26 allowance: audit first, and a lost session stops the change before Usage', async () => {
  const events = [];
  const admin = realAdmin({ events });
  await withApp({ admin }, async ({ call, sessions, signedIn }) => {
    // Lookups are: the guard, then before the change.
    sessions.push(signedIn, null);
    assert.equal((await call('PUT', ALLOWANCE)).status, 401);
    assert.deepEqual(events, ['audit saved']);
  });

  const unaudited = [];
  await withApp(
    { admin: realAdmin({ events: unaudited, auditFails: true }) },
    async ({ call }) => {
      const response = await call('PUT', ALLOWANCE);
      assert.deepEqual(
        [response.status, response.body.code],
        [503, 'unavailable'],
      );
    },
  );
  assert.ok(!unaudited.includes('usage'));
});

test('API-58 shutdown waits for admitted staff work, then closes both pools and telemetry', async () => {
  const events = [];
  let release;
  const lookup = new Promise((resolve) => (release = resolve));
  const admin = realAdmin({ events, lookup });
  await withApp({ admin, events }, async ({ app, call }) => {
    const response = call('GET', 'accounts/user-1');
    await settle();
    const closing = app.close();
    await settle();
    assert.deepEqual(events, []);
    release();
    // Session lookups are already closed, so the account is withheld.
    assert.notEqual((await response).status, 200);
    await closing;
    assert.deepEqual(events, [
      'audit saved',
      'admin pool closed',
      'runtime pool closed',
      'telemetry flushed',
    ]);
    const after = await admin.operations.me({
      actorId: 'user-1',
      recheckSession: async () => 'current',
    });
    assert.deepEqual(after, { ok: false, code: 'unavailable' });
  });
});
