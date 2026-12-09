import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAdminOperations } from '@offscreen/admin';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createApp } from '../dist/src/app.js';

const { fetch, setTimeout } = globalThis;
const ORIGIN = 'http://localhost:3000';
const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ID = '11111111-1111-4111-8111-111111111111';
const COMMAND = '22222222-2222-4222-8222-222222222222';
const ALLOWANCE = `accounts/user-1/usage/allowance/${COMMAND}`;
const LANE = '33333333-3333-4333-8333-333333333333';
const BODY = {
  laneId: LANE,
  accountId: ID,
  expectedRevision: '0',
  limitMicrousd: '1000000',
  reason: 'local development',
};
const ROUTES = [
  ['GET', 'me'],
  ['GET', 'accounts'],
  ['GET', 'accounts/user-1'],
  ['GET', 'accounts/user-1/usage'],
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
    db: {},
    close: async () => void events.push('runtime pool closed'),
  };
  const auth = createAuth(database.db, {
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
  const app = await createApp(database, auth, ORIGIN, {
    admin,
    onShutdown: async () => void events.push('telemetry flushed'),
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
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
    stopAdmission: () => {},
    settled: async () => {},
    ...operations,
  },
  close: async () => {},
});

/** The real staff operations over fake storage. */
function realAdmin({ events = [], usage = {}, auditFails = false } = {}) {
  const db = {
    select: () => ({
      from: () => ({
        where: async () => [
          { id: 'user-1', name: 'Ada', createdAt: new Date(0) },
        ],
      }),
    }),
    insert: () => ({
      values: async () => {
        if (auditFails) throw new Error('postgres://leaked');
        events.push('audit saved');
      },
    }),
  };
  const accountAdministration = {
    setAccountAllowance: async () => {
      events.push('allowance saved');
      return { status: 'applied', actionId: COMMAND, resultRevision: '1' };
    },
    ...usage,
  };
  return {
    operations: createAdminOperations({
      db,
      accountAdministration,
      environment: ENVIRONMENT,
      grants: GRANTS,
    }),
    close: async () => void events.push('admin pool closed'),
  };
}

test('without the local admin registration no admin route exists', async () => {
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

test('every route needs a session and the owner tag; the write needs the origin', async () => {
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

test('the routes pass the session user and validated input to the operations', async () => {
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

test('each refusal code has its HTTP status', async () => {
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
          },
        ],
      );
    }
  });
});

test('allowance: the lane reaches Usage unchanged; a lane mismatch saves nothing', async () => {
  const seen = [];
  let answer = { status: 'applied', actionId: COMMAND, resultRevision: '1' };
  const admin = realAdmin({
    usage: {
      setAccountAllowance: async (input) => {
        seen.push(input);
        return answer;
      },
    },
  });
  await withApp({ admin }, async ({ call }) => {
    assert.equal((await call('PUT', ALLOWANCE)).status, 200);
    assert.equal(seen[0].laneId, LANE);
    answer = { status: 'denied', reason: 'lane_mismatch' };
    const refused = await call('PUT', ALLOWANCE);
    assert.deepEqual(
      [refused.status, refused.body.code],
      [409, 'allowance_unavailable'],
    );
    const malformed = await call('PUT', ALLOWANCE, {
      body: { ...BODY, laneId: 'scripted' },
    });
    assert.deepEqual(
      [malformed.status, malformed.body.code],
      [400, 'invalid_request'],
    );
    assert.equal(seen.length, 2);
  });
});

test('the session is looked up again before a response is released', async () => {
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

test('allowance: audit first, and no receipt or "nothing changed" claim after a lost session', async () => {
  const { APIError } = await import('@offscreen/authn');
  const storageFailure = APIError.from('INTERNAL_SERVER_ERROR', {
    code: 'FAILED_TO_GET_SESSION',
    message: 'x',
  });
  const events = [];
  const admin = realAdmin({ events });
  await withApp({ admin }, async ({ call, sessions, signedIn }) => {
    const saved = await call('PUT', ALLOWANCE);
    assert.deepEqual(
      [saved.status, saved.body],
      [200, { status: 'applied', actionId: COMMAND, resultRevision: '1' }],
    );
    assert.deepEqual(events, ['audit saved', 'allowance saved']);

    // Lookups are: the guard, before the change, after the change.
    for (const [after, status, code] of [
      [storageFailure, 503, 'outcome_unknown'],
      [null, 401, 'unauthenticated'],
    ]) {
      events.length = 0;
      sessions.push(signedIn, signedIn, after);
      const response = await call('PUT', ALLOWANCE);
      assert.deepEqual([response.status, response.body.code], [status, code]);
      assert.equal(response.body.actionId, undefined);
      assert.deepEqual(events, ['audit saved', 'allowance saved']);
    }

    events.length = 0;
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
  assert.ok(!unaudited.includes('allowance saved'));
});

test('shutdown waits for admitted staff work, then closes both pools and telemetry', async () => {
  const events = [];
  let started;
  let release;
  const running = new Promise((resolve) => (started = resolve));
  const held = new Promise((resolve) => (release = resolve));
  const admin = realAdmin({
    events,
    usage: {
      setAccountAllowance: async () => {
        started();
        await held;
        events.push('allowance saved');
        return { status: 'applied', actionId: COMMAND, resultRevision: '1' };
      },
    },
  });
  await withApp({ admin, events }, async ({ app, call }) => {
    const response = call('PUT', ALLOWANCE);
    await running;
    const closing = app.close();
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepEqual(events, ['audit saved']);
    release();
    // Session lookups are already closed, so the receipt is withheld.
    assert.equal((await response).body.code, 'outcome_unknown');
    await closing;
    assert.deepEqual(events, [
      'audit saved',
      'allowance saved',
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
