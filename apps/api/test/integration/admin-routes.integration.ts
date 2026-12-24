import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createAdminServices } from '@offscreen/admin';
import { APIError } from '@offscreen/authn';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { LocalAdmin } from '../../src/modules/admin/admin.module.js';
import {
  COOKIE,
  database,
  ORIGIN,
  SIGNED_IN,
  withApp as serve,
  type Found,
} from '../fixtures/api-app.js';
import { bodyOf, settle } from '../fixtures/in-memory.js';
import { stub } from '../fixtures/stub.js';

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
const SPENDING = `accounts/user-1/usage/spending?mode=live&cursor=${encodeURIComponent(JSON.stringify(AFTER))}`;
const ROUTES = [
  ['GET', 'me'],
  ['GET', 'accounts'],
  ['GET', 'accounts/user-1'],
  ['GET', 'accounts/user-1/usage'],
  ['GET', SPENDING],
  ['PUT', ALLOWANCE],
] as const;

type Grants = Parameters<typeof createAdminServices>[0]['grants'];
const grant = (
  action: Grants[number]['action'],
  resourceUserId: string | null,
): Grants[number] => ({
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

type Call = (
  method: string,
  path: string,
  headers?: Record<string, string>,
) => Promise<{ status: number; body: Record<string, unknown> }>;
type Running = Readonly<{
  app: NestExpressApplication;
  call: Call;
  /** What the next session lookups find; after them, the signed-in session. */
  sessions: (Found | Error | null)[];
}>;

/** The real app and guards; `sessions` replaces the signed-in session lookup by lookup. */
async function withApp(
  { admin, events = [] }: { admin?: LocalAdmin; events?: string[] },
  run: (running: Running) => Promise<void>,
): Promise<void> {
  const sessions: Running['sessions'] = [];
  await serve(
    {
      admin,
      over: database({
        db: scriptedDatabase().db,
        close: () => {
          events.push('runtime pool closed');
          return Promise.resolve();
        },
      }),
      lookup: () => {
        const [next = SIGNED_IN] = sessions.splice(0, 1);
        return next instanceof Error
          ? Promise.reject(next)
          : Promise.resolve(next);
      },
    },
    async ({ app, fetch, url, owner }) => {
      const call: Call = async (method, path, headers) => {
        const response = await fetch(`${url}/api/admin/${path}`, {
          method,
          headers: {
            cookie: COOKIE,
            origin: ORIGIN,
            'x-offscreen-owner': owner,
            'content-type': 'application/json',
            ...headers,
          },
          body: method === 'PUT' ? JSON.stringify(BODY) : null,
        });
        return { status: response.status, body: await bodyOf(response) };
      };
      await run({ app, call, sessions });
    },
  );
}

/** Staff operations that no case may reach. */
const unreachedAdmin = (): LocalAdmin => ({
  operations: stub<LocalAdmin['operations']>({
    stopAdmission: () => undefined,
    settled: () => Promise.resolve(),
  }),
  close: () => Promise.resolve(),
});

/**
 * The real staff operations over fake storage. Usage expects no statement: any use of its login
 * fails the case, so these tests stop before a change could be saved. Answers after Usage wrote
 * are proven in packages/domain/admin/test/integration.
 */
function realAdmin({
  events = [],
  auditFails = false,
  lookup,
}: {
  events?: string[];
  auditFails?: boolean;
  lookup?: Promise<void>;
} = {}): LocalAdmin {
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
        if (auditFails) {
          return new Error('postgres://leaked');
        }
        events.push('audit saved');
        return [];
      },
    },
  ]);
  return {
    operations: createAdminServices({
      db,
      usageDb: scriptedDatabase().db,
      environment: ENVIRONMENT,
      grants: GRANTS,
    }),
    close: () => {
      events.push('admin pool closed');
      return Promise.resolve();
    },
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
  await withApp({ admin: unreachedAdmin() }, async ({ call, sessions }) => {
    for (const [method, path] of ROUTES) {
      sessions.push(null);
      assert.equal((await call(method, path)).status, 401, path);
      const stale = await call(method, path, {
        'x-offscreen-owner': 'A'.repeat(43),
      });
      assert.ok([400, 409].includes(stale.status), path);
      const missing = await call(method, path, {
        'x-offscreen-owner': '',
      });
      assert.ok([400, 428].includes(missing.status), path);
    }
    const foreign = await call('PUT', ALLOWANCE, {
      origin: 'http://evil.example',
    });
    assert.deepEqual(
      [foreign.status, foreign.body.code],
      [403, 'invalid_origin'],
    );
  });
});

test('API-25 the session is looked up again before a response is released', async () => {
  const storageFailure = APIError.from('INTERNAL_SERVER_ERROR', {
    code: 'FAILED_TO_GET_SESSION',
    message: 'postgres://leaked',
  });
  await withApp({ admin: realAdmin() }, async ({ call, sessions }) => {
    assert.deepEqual((await call('GET', 'me')).body.environment, ENVIRONMENT);
    for (const [second, status, code] of [
      [{ ...SIGNED_IN, session: { id: 's-2' } }, 409, 'web_owner_changed'],
      [null, 401, 'unauthenticated'],
      [storageFailure, 503, 'unavailable'],
    ] as const) {
      sessions.push(SIGNED_IN, second);
      const response = await call('GET', 'me');
      assert.deepEqual([response.status, response.body.code], [status, code]);
    }
  });
});

test('API-25 API-26 allowance: audit first, and a lost session stops the change before Usage', async () => {
  const events: string[] = [];
  const admin = realAdmin({ events });
  await withApp({ admin }, async ({ call, sessions }) => {
    // Lookups are: the guard, then before the change.
    sessions.push(SIGNED_IN, null);
    assert.equal((await call('PUT', ALLOWANCE)).status, 401);
    assert.deepEqual(events, ['audit saved']);
  });

  await withApp(
    { admin: realAdmin({ auditFails: true }) },
    async ({ call }) => {
      const response = await call('PUT', ALLOWANCE);
      assert.deepEqual(
        [response.status, response.body.code],
        [503, 'unavailable'],
      );
    },
  );
});

test('API-58 shutdown waits for admitted staff work, then closes both pools', async () => {
  const events: string[] = [];
  let release: () => void = () => undefined;
  const lookup = new Promise<void>((resolve) => (release = resolve));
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
    ]);
    const after = await admin.operations.me({
      actorId: 'user-1',
      recheckSession: () => Promise.resolve('current'),
    });
    assert.deepEqual(after, { ok: false, code: 'unavailable' });
  });
});
