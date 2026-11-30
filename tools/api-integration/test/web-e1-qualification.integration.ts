/**
 * NEXT-E1-20 T02: native admission and browser qualification fixtures (Q2 A-E, Q1 old API).
 *
 * Sequential node:test groups, 240s each. Every secret-bearing comparison is made in memory and
 * asserted as a boolean (assert.ok with a static label); raw tags, cookies and session rows are
 * never printed. Cleanup is scoped to created users, UUIDs and child rows only.
 */
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import type { BrowserContext, Page } from 'playwright';
import { bootstrapAdminStaff } from '@offscreen/admin';
import type { Database } from '@offscreen/db';
import {
  createScriptedContinuations,
  createScriptedOpenings,
  scriptedOpeningPresentation,
  scriptedTimedContinuation,
} from '@offscreen/story-engine/generations';
import { incrementStoryViewVersion } from '@offscreen/story-engine/stories';
import {
  latestOpeningSchema,
  openingPreviewSchema,
} from '@offscreen/story-interface/openings';
import {
  canonicalResolutionRequestJson,
  resolutionOperationReceiptSchema,
  storySnapshotSchema,
  storyUpdateHintSchema,
} from '@offscreen/story-interface/stories';
import { withApiOnlyAuth } from './helpers/api-only-auth.js';
import { withAppIntegration } from './helpers/app-integration.js';
import {
  cookiesFromHeader,
  withBrowserSession,
} from './helpers/browser-session.js';
import { requireCookie } from './helpers/require.js';

/* Browser-side globals used only inside Playwright-evaluated callbacks (no DOM lib here). */
/* eslint-disable @typescript-eslint/no-explicit-any */
declare const window: any;
declare const document: any;
declare const SubtleCrypto: any;
declare const MutationObserver: any;
type Node = any;
type AlgorithmIdentifier = any;
type BufferSource = any;

const GROUP_TIMEOUT = 240_000;
const FETCH_TIMEOUT = 10_000;
const BROWSER_WAIT = 30_000;
const WEB_ORIGIN = 'http://127.0.0.1:3100';

type Row = Record<string, unknown>;

async function rows(
  database: Database,
  sql: string,
  params: unknown[] = [],
): Promise<Row[]> {
  const result = (await database.db.$client.query(sql, params)) as {
    rows: Row[];
  };
  return result.rows;
}

function sha256Hex(value: Buffer | string) {
  return createHash('sha256').update(value).digest('hex');
}

async function waitUntil(
  predicate: () => boolean | Promise<boolean>,
  timeoutMs: number,
  what: string,
) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await predicate()) return;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await delay(100);
  }
}

function deferred<T = void>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

// ---------------------------------------------------------------- guarded v1 HTTP

type V1Result = {
  status: number;
  /** Protocol marker present on the response. */
  marked: boolean;
  tag: string | null;
  setCookies: string[];
  code: string | null;
  text: string;
  json: unknown;
};

type V1Options = {
  cookie?: string | undefined;
  tag?: string | undefined;
  body?: unknown;
  rawBody?: string;
  /** undefined: configured web origin; null: omit; string: explicit. */
  origin?: string | null;
  unmarked?: boolean;
};

async function v1(
  apiOrigin: string,
  method: string,
  route: string,
  options: V1Options = {},
): Promise<V1Result> {
  // Test-only transport isolation between sequential fixture server incarnations.
  const headers: Record<string, string> = { connection: 'close' };
  if (!options.unmarked) headers['x-offscreen-web-protocol'] = '1';
  if (options.cookie) headers['cookie'] = options.cookie;
  if (options.tag !== undefined) headers['x-offscreen-owner'] = options.tag;
  const origin = options.origin === undefined ? WEB_ORIGIN : options.origin;
  if (origin !== null) headers['origin'] = origin;
  let body: string | undefined;
  if (options.rawBody !== undefined) {
    body = options.rawBody;
    headers['content-type'] = 'application/json';
  } else if (options.body !== undefined) {
    body = JSON.stringify(options.body);
    headers['content-type'] = 'application/json';
  }
  const response = await fetch(`${apiOrigin}${route}`, {
    method,
    headers,
    ...(body !== undefined ? { body } : {}),
    redirect: 'manual',
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  const text = await response.text();
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  const code =
    json && typeof json === 'object' && 'code' in json
      ? String((json as { code: unknown }).code)
      : null;
  return {
    status: response.status,
    marked: response.headers.get('x-offscreen-web-protocol') === '1',
    tag: response.headers.get('x-offscreen-owner'),
    setCookies: response.headers.getSetCookie(),
    code,
    text,
    json,
  };
}

/** Native http.request so duplicate owner headers really go on the wire twice. */
function rawV1(
  apiOrigin: string,
  method: string,
  route: string,
  headers: Record<string, string | string[]>,
  body?: string,
): Promise<{ status: number; marked: boolean; tag: string | null }> {
  return new Promise((resolve, reject) => {
    const url = new URL(`${apiOrigin}${route}`);
    const req = http.request(
      {
        host: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          'x-offscreen-web-protocol': '1',
          ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
          ...headers,
        },
        timeout: FETCH_TIMEOUT,
      },
      (res) => {
        res.resume();
        res.on('end', () => {
          const tag = res.headers['x-offscreen-owner'];
          resolve({
            status: res.statusCode ?? 0,
            marked: res.headers['x-offscreen-web-protocol'] === '1',
            tag: typeof tag === 'string' ? tag : null,
          });
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('raw request timeout')));
    req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}

function draftBody(title: string) {
  return {
    expectedRevision: 0,
    storyteller: null,
    openingContentId: null,
    characterName: '',
    title,
    premise: 'fixture',
    storytellingDirection: '',
  };
}

async function draftRows(database: Database, id: string) {
  return rows(
    database,
    'SELECT id, owner_id, revision, title FROM story_draft WHERE id = $1',
    [id],
  );
}

async function deleteDrafts(database: Database, ids: string[]) {
  if (ids.length === 0) return;
  await database.db.$client.query(
    'DELETE FROM draft_opening WHERE draft_id = ANY($1::uuid[])',
    [ids],
  );
  await database.db.$client.query(
    'DELETE FROM story_draft WHERE id = ANY($1::uuid[])',
    [ids],
  );
}

async function bootstrapTag(apiOrigin: string, cookie: string) {
  const first = await v1(apiOrigin, 'GET', '/api/web/v1/me', { cookie });
  assert.equal(first.status, 200);
  assert.ok(first.marked, 'bootstrap response carries the protocol marker');
  assert.ok(first.tag, 'bootstrap response carries an owner tag');
  const again = await v1(apiOrigin, 'GET', '/api/web/v1/me', { cookie });
  assert.ok(again.tag === first.tag, 'same session keeps a stable owner tag');
  return { tag: first.tag as string, dto: first.json };
}

function adminCookieFrom(result: V1Result): string | null {
  const line = result.setCookies.find(
    (entry) =>
      entry.startsWith('offscreen-admin=') ||
      entry.startsWith('__Host-offscreen-admin='),
  );
  return line ? (line.split(';', 1)[0] ?? null) : null;
}

function cookieNamed(cookies: string[], name: string) {
  return cookies.find((entry) => entry.includes(`${name}=`));
}

// ---------------------------------------------------------------- A. real guard/effects

test(
  'web-e1 A1: plain host guard, effects, terminal consent, chamber-tools absence',
  { timeout: GROUP_TIMEOUT },
  async () => {
    await withApiOnlyAuth(
      async (ctx) => {
        const { database, apiOrigin, helpers, user, cookie, otherCookie } = ctx;
        const a2Login = await helpers.login({ userId: user.id });
        const a2Cookie = requireCookie(a2Login.headers);
        const created: string[] = [];
        const pairings: string[] = [];
        try {
          const a1 = await bootstrapTag(apiOrigin, cookie);
          const a2 = await bootstrapTag(apiOrigin, a2Cookie);
          const b1 = await bootstrapTag(apiOrigin, otherCookie);
          assert.ok(a1.tag !== b1.tag, 'distinct users have distinct tags');
          assert.ok(a1.tag !== a2.tag, 'distinct sessions have distinct tags');
          const dto = a1.dto as Record<string, unknown>;
          assert.equal(
            JSON.stringify(Object.keys(dto).sort()),
            JSON.stringify(['email', 'id', 'name']),
          );
          assert.ok(
            !JSON.stringify(dto).includes(ctx.helpers ? 'token' : 'token'),
            'safe DTO carries no token field',
          );

          const canary = `web-e1-canary-${randomUUID()}`;
          const target = randomUUID();
          created.push(target);
          const path = `/api/web/v1/drafts/${target}`;
          const absentAfter = async (label: string) => {
            assert.equal(
              (await draftRows(database, target)).length,
              0,
              `${label}: no draft row`,
            );
          };
          assert.equal((await draftRows(database, target)).length, 0);

          const stale = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            tag: a1.tag,
            body: draftBody(canary),
          });
          assert.equal(stale.status, 409);
          assert.equal(stale.code, 'web_owner_changed');
          assert.ok(stale.marked && stale.tag === null, 'stale: marker only');
          await absentAfter('A1 tag with B1 cookie');

          const sameUserOtherSession = await v1(apiOrigin, 'PUT', path, {
            cookie: a2Cookie,
            tag: a1.tag,
            body: draftBody(canary),
          });
          assert.equal(sameUserOtherSession.status, 409);
          await absentAfter('A1 tag with A2 cookie');

          const missing = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            body: draftBody(canary),
          });
          assert.equal(missing.status, 428);
          assert.equal(missing.code, 'web_owner_required');
          await absentAfter('missing tag');

          const duplicate = await rawV1(
            apiOrigin,
            'PUT',
            path,
            {
              cookie: otherCookie,
              origin: WEB_ORIGIN,
              'x-offscreen-owner': [b1.tag, b1.tag],
            },
            JSON.stringify(draftBody(canary)),
          );
          assert.ok(
            duplicate.status === 400 && duplicate.marked,
            'duplicate owner header is refused as malformed with marker',
          );
          await absentAfter('duplicate tag');

          const wrongOrigin = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            tag: b1.tag,
            origin: 'http://127.0.0.1:9',
            body: draftBody(canary),
          });
          assert.equal(wrongOrigin.status, 403);
          await absentAfter('wrong Origin');

          const oversized = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            tag: b1.tag,
            rawBody: JSON.stringify(draftBody('x'.repeat(70 * 1024))),
          });
          assert.ok(
            oversized.status === 413 || oversized.status === 400,
            'oversized body refused',
          );
          await absentAfter('oversized body');

          const positive = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            tag: b1.tag,
            body: draftBody(canary),
          });
          assert.ok(positive.status < 300, 'matching B1 write admitted');
          const after = await draftRows(database, target);
          assert.equal(after.length, 1);
          assert.equal(after[0]?.['owner_id'], ctx.otherUser.id);
          assert.equal(Number(after[0]?.['revision']), 1);
          const replay = await v1(apiOrigin, 'PUT', path, {
            cookie: otherCookie,
            tag: b1.tag,
            body: draftBody(canary),
          });
          assert.ok(replay.status < 300, 'identical replay accepted');
          const replayed = await draftRows(database, target);
          assert.equal(replayed.length, 1);
          assert.equal(Number(replayed[0]?.['revision']), 1);

          // Legacy unversioned matching caller still succeeds.
          const legacyId = randomUUID();
          created.push(legacyId);
          const legacy = await fetch(`${apiOrigin}/api/drafts/${legacyId}`, {
            method: 'PUT',
            headers: {
              cookie: otherCookie,
              origin: WEB_ORIGIN,
              'content-type': 'application/json',
            },
            body: JSON.stringify(draftBody(`legacy-${canary}`)),
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          assert.ok(legacy.status < 300, 'legacy unversioned caller succeeds');
          assert.equal((await draftRows(database, legacyId)).length, 1);

          // No chamber-tools on the plain host; no bearer fallback on a v1 route.
          const qa = await fetch(`${apiOrigin}/api/chamber-tools/qa/cases`, {
            headers: { cookie },
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          assert.equal(qa.status, 404);
          const bearer = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
            cookie,
          });
          assert.equal(bearer.status, 200);
          // Authorization is rejected before identity resolution on v1
          // (INTERFACES §A; matchWebV1): bearer-only and bearer-plus-valid-
          // cookie refuse identically; neither is an identity source.
          const bearerHeaders = {
            'x-offscreen-web-protocol': '1',
            authorization: 'Bearer web-e1-fixture-not-a-token',
          };
          for (const [label, headers] of [
            ['bearer only', bearerHeaders],
            ['bearer plus valid cookie', { ...bearerHeaders, cookie }],
          ] as const) {
            const refused = await fetch(`${apiOrigin}/api/web/v1/me`, {
              headers,
              signal: AbortSignal.timeout(FETCH_TIMEOUT),
            });
            const refusedText = await refused.text();
            let refusedCode: unknown = null;
            try {
              const parsed = JSON.parse(refusedText) as { code?: unknown };
              refusedCode = parsed.code;
            } catch {
              refusedCode = null;
            }
            assert.equal(refused.status, 400, label);
            assert.equal(refusedCode, 'web_malformed', label);
            assert.equal(
              refused.headers.get('x-offscreen-web-protocol'),
              '1',
              label,
            );
            assert.equal(refused.headers.get('x-offscreen-owner'), null, label);
            assert.deepEqual(refused.headers.getSetCookie(), [], label);
          }
          // Distinct case: no bearer and no cookie is an unauthenticated 401.
          const unauthenticated = await v1(apiOrigin, 'GET', '/api/web/v1/me');
          assert.equal(unauthenticated.status, 401);

          // Terminal pairing: create legacy; guarded approve only.
          const createPairing = await fetch(
            `${apiOrigin}/api/terminal-auth/pairings`,
            {
              method: 'POST',
              headers: {
                'content-type': 'application/json',
                origin: WEB_ORIGIN,
              },
              body: JSON.stringify({
                challengeSha256: sha256Hex(randomBytes(32)),
                label: 'web-e1-fixture',
              }),
              signal: AbortSignal.timeout(FETCH_TIMEOUT),
            },
          );
          assert.equal(createPairing.status, 201);
          const pairing = (await createPairing.json()) as {
            pairingId: string;
            code: string;
          };
          pairings.push(pairing.pairingId);
          const pairingRow = () =>
            rows(
              database,
              'SELECT state, owner_id, approved_at, consumed_at FROM terminal_device_pairing WHERE id = $1',
              [pairing.pairingId],
            );
          const before = await pairingRow();
          assert.equal(before[0]?.['state'], 'pending');
          assert.equal(before[0]?.['owner_id'], null);
          const approvePath = `/api/web/v1/terminal-auth/pairings/${pairing.pairingId}/approve`;
          const refusedApprove = await v1(apiOrigin, 'POST', approvePath, {
            cookie: otherCookie,
            tag: a1.tag,
            body: { userCode: pairing.code },
          });
          assert.equal(refusedApprove.status, 409);
          const unchanged = await pairingRow();
          assert.equal(unchanged[0]?.['state'], 'pending');
          assert.equal(unchanged[0]?.['owner_id'], null);
          assert.equal(unchanged[0]?.['approved_at'], null);
          const approved = await v1(apiOrigin, 'POST', approvePath, {
            cookie,
            tag: a1.tag,
            body: { userCode: pairing.code },
          });
          assert.equal(approved.status, 204);
          const done = await pairingRow();
          assert.equal(done[0]?.['state'], 'approved');
          assert.equal(done[0]?.['owner_id'], user.id);
          assert.equal(done[0]?.['consumed_at'], null);
        } finally {
          if (pairings.length > 0) {
            await database.db.$client.query(
              'DELETE FROM terminal_device_pairing WHERE id = ANY($1::uuid[])',
              [pairings],
            );
          }
          await deleteDrafts(database, created);
        }
      },
      { webE1Mode: 'plain' },
    );
  },
);

test(
  'web-e1 A2: fixed-disabled refuses marked v1, legacy resolver unchanged',
  { timeout: GROUP_TIMEOUT },
  async () => {
    await withApiOnlyAuth(
      async ({ apiOrigin, cookie, database }) => {
        const legacy = await fetch(`${apiOrigin}/api/me`, {
          headers: { cookie },
          signal: AbortSignal.timeout(FETCH_TIMEOUT),
        });
        assert.equal(legacy.status, 200);
        const marked = await v1(apiOrigin, 'GET', '/api/web/v1/me', { cookie });
        assert.equal(marked.status, 503);
        assert.equal(marked.code, 'web_unavailable');
        assert.ok(marked.marked && marked.tag === null, 'marked refusal only');
        const id = randomUUID();
        const write = await v1(apiOrigin, 'PUT', `/api/web/v1/drafts/${id}`, {
          cookie,
          tag: 'x',
          body: draftBody('web-e1-disabled'),
        });
        assert.ok(write.status >= 400, 'marked write refused');
        assert.equal((await draftRows(database, id)).length, 0);
      },
      { webE1Mode: 'fixed-disabled' },
    );
  },
);

test(
  'web-e1 A3: fixed-admitted needs the matching native cookie',
  { timeout: GROUP_TIMEOUT },
  async () => {
    await withApiOnlyAuth(
      async ({ apiOrigin, cookie, otherCookie, database }) => {
        const matching = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie,
        });
        assert.equal(matching.status, 200);
        assert.ok(matching.tag, 'matching cookie obtains a tag');
        const missing = await v1(apiOrigin, 'GET', '/api/web/v1/me');
        assert.equal(missing.status, 401);
        assert.ok(missing.tag === null, 'missing cookie obtains no tag');
        const wrong = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie: otherCookie,
        });
        assert.equal(wrong.status, 401);
        assert.ok(wrong.tag === null, 'other cookie obtains no tag');
        const id = randomUUID();
        const effect = await v1(apiOrigin, 'PUT', `/api/web/v1/drafts/${id}`, {
          cookie: otherCookie,
          tag: matching.tag as string,
          body: draftBody('web-e1-fixed-b'),
        });
        assert.ok(effect.status >= 400, 'B cookie refused before effect');
        assert.equal((await draftRows(database, id)).length, 0);
      },
      { webE1Mode: 'fixed-admitted' },
    );
  },
);

// ---------------------------------------------------------------- B. native lifecycle and staff

test(
  'web-e1 B1: native renewal, sign-out postcondition, stale-session non-revocation',
  { timeout: GROUP_TIMEOUT },
  async () => {
    await withApiOnlyAuth(
      async ({ apiOrigin, database, auth, helpers, user }) => {
        const sessionRow = (token: string) =>
          rows(
            database,
            'SELECT id, expires_at FROM session WHERE token = $1',
            [token],
          );
        const authContext = await auth.$context;
        const now = Date.now();
        const aging = await helpers.login({ userId: user.id });
        await authContext.internalAdapter.updateSession(aging.token, {
          expiresAt: new Date(now + 2 * 86_400_000),
          updatedAt: new Date(now - 2 * 86_400_000),
        });
        const agingCookie = requireCookie(aging.headers);
        const before = (await sessionRow(aging.token))[0];
        assert.ok(before, 'aging session row exists');
        const boot = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie: agingCookie,
        });
        assert.equal(boot.status, 200);
        assert.equal(boot.setCookies.length, 0);
        const afterBoot = (await sessionRow(aging.token))[0];
        assert.ok(
          new Date(String(afterBoot?.['expires_at'])).getTime() ===
            new Date(String(before['expires_at'])).getTime(),
          'observational bootstrap does not extend expiry',
        );
        assert.ok(
          typeof boot.tag === 'string' && boot.tag.length > 0,
          'bootstrap returned a valid owner tag before refresh',
        );
        const refreshed = await v1(
          apiOrigin,
          'POST',
          '/api/web/v1/session/refresh',
          { cookie: agingCookie, tag: boot.tag as string },
        );
        assert.equal(refreshed.status, 200);
        assert.ok(refreshed.tag === boot.tag, 'refresh keeps the same tag');
        assert.ok(
          refreshed.setCookies.length > 0 &&
            Boolean(cookieNamed(refreshed.setCookies, 'session_token')),
          'refresh forwards native cookies individually',
        );
        const afterRefresh = (await sessionRow(aging.token))[0];
        assert.ok(
          afterRefresh?.['id'] === before['id'],
          'refresh keeps the native session id',
        );
        assert.ok(
          new Date(String(afterRefresh?.['expires_at'])).getTime() >
            new Date(String(before['expires_at'])).getTime(),
          'refresh extends the persisted expiry',
        );
        const stillBoot = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie: agingCookie,
        });
        assert.ok(stillBoot.tag === boot.tag, 'follow-up bootstrap same tag');

        // Sign-out with a separate fresh login.
        const doomed = await helpers.login({ userId: user.id });
        const doomedCookie = requireCookie(doomed.headers);
        const doomedBoot = await bootstrapTag(apiOrigin, doomedCookie);
        const bystander = await helpers.login({ userId: user.id });
        const bystanderCookie = requireCookie(bystander.headers);
        const bystanderBoot = await bootstrapTag(apiOrigin, bystanderCookie);
        const staleSignOut = await v1(
          apiOrigin,
          'POST',
          '/api/web/v1/session/sign-out',
          { cookie: bystanderCookie, tag: doomedBoot.tag },
        );
        assert.equal(staleSignOut.status, 409);
        assert.equal((await sessionRow(bystander.token)).length, 1);
        const signOut = await v1(
          apiOrigin,
          'POST',
          '/api/web/v1/session/sign-out',
          { cookie: doomedCookie, tag: doomedBoot.tag },
        );
        assert.equal(signOut.status, 204);
        assert.ok(
          signOut.setCookies.some((c) => /Max-Age=0/i.test(c)),
          'sign-out forwards individual clearing cookies',
        );
        assert.equal((await sessionRow(doomed.token)).length, 0);
        const afterOut = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie: doomedCookie,
        });
        assert.equal(afterOut.status, 401);
        assert.ok(afterOut.tag === null, 'revoked cookie yields no tag');
        const survivor = await v1(apiOrigin, 'GET', '/api/web/v1/me', {
          cookie: bystanderCookie,
        });
        assert.ok(
          survivor.status === 200 && survivor.tag === bystanderBoot.tag,
          'other session of the same user is untouched',
        );
      },
      { webE1Mode: 'plain' },
    );
  },
);

test(
  'web-e1 B2: staff enter, distinct staff tags, stale staff tag effects, epoch',
  { timeout: GROUP_TIMEOUT },
  async () => {
    await withApiOnlyAuth(
      async ({ apiOrigin, database, user, cookie }) => {
        const boot = await bootstrapAdminStaff(database, {
          authUserId: user.id,
          environment: 'local',
          actorLabel: 'web-e1',
        });
        await database.db.$client.query(
          `UPDATE admin_capability_assignment SET scope = $2::jsonb WHERE id = $1`,
          [
            boot.assignmentId,
            JSON.stringify({ environments: ['local'], playerIds: [user.id] }),
          ],
        );
        const player = await bootstrapTag(apiOrigin, cookie);
        const enter = async () => {
          const res = await v1(
            apiOrigin,
            'POST',
            '/api/web/v1/admin/session/enter',
            { cookie, tag: player.tag },
          );
          assert.equal(res.status, 200);
          const admin = adminCookieFrom(res);
          assert.ok(admin && res.tag, 'enter yields admin cookie and staff tag');
          const self = res.json as { staffPrincipalId: string };
          return {
            staffTag: res.tag as string,
            staffCookie: `${cookie}; ${admin}`,
            staffId: self.staffPrincipalId,
          };
        };
        const first = await enter();
        const second = await enter();
        assert.ok(first.staffId === second.staffId, 'same principal');
        assert.ok(first.staffTag !== second.staffTag, 'distinct staff tags');
        const staffId = first.staffId;
        const snapshot = () =>
          rows(
            database,
            'SELECT id, last_seen_at, idle_expires_at, revoked_at FROM admin_staff_session WHERE staff_principal_id = $1 ORDER BY id',
            [staffId],
          );
        // Age last_seen so a touch is discriminable.
        await database.db.$client.query(
          `UPDATE admin_staff_session SET last_seen_at = last_seen_at - interval '1 hour' WHERE staff_principal_id = $1`,
          [staffId],
        );
        const aged = await snapshot();
        const accessPath = `/api/web/v1/admin/staff/${staffId}/access`;
        const staleAccess = await v1(apiOrigin, 'GET', accessPath, {
          cookie: second.staffCookie,
          tag: first.staffTag,
        });
        assert.equal(staleAccess.status, 409);
        assert.equal(staleAccess.setCookies.length, 0);
        const staleExit = await v1(
          apiOrigin,
          'POST',
          '/api/web/v1/admin/session/exit',
          { cookie: second.staffCookie, tag: first.staffTag },
        );
        assert.equal(staleExit.status, 409);
        assert.equal(staleExit.setCookies.length, 0);
        assert.ok(
          JSON.stringify(await snapshot()) === JSON.stringify(aged),
          'refused staff operations do not touch or revoke any staff session',
        );
        const valid = await v1(apiOrigin, 'GET', accessPath, {
          cookie: second.staffCookie,
          tag: second.staffTag,
        });
        assert.equal(valid.status, 200);
        const touched = await snapshot();
        assert.ok(
          touched.some(
            (row, i) =>
              new Date(String(row['last_seen_at'])).getTime() >
              new Date(String(aged[i]?.['last_seen_at'])).getTime(),
          ),
          'valid ordinary staff GET touches exactly the admitted session',
        );
        assert.equal(
          touched.filter((row) => row['revoked_at'] !== null).length,
          0,
        );
        const exit = await v1(
          apiOrigin,
          'POST',
          '/api/web/v1/admin/session/exit',
          { cookie: second.staffCookie, tag: second.staffTag },
        );
        assert.equal(exit.status, 200);
        const exited = await snapshot();
        assert.equal(
          exited.filter((row) => row['revoked_at'] !== null).length,
          1,
          'valid exit revokes only the admitted row',
        );

        // Epoch change refuses the previous staff tag.
        const third = await enter();
        const bump = (await database.db.$client.query(
          'UPDATE admin_staff_principal SET access_epoch = access_epoch + 1 WHERE id = $1',
          [staffId],
        )) as { rowCount: number | null };
        assert.equal(bump.rowCount, 1);
        const afterEpoch = await v1(apiOrigin, 'GET', accessPath, {
          cookie: third.staffCookie,
          tag: third.staffTag,
        });
        assert.ok(
          afterEpoch.status >= 400 && afterEpoch.tag === null,
          'previous staff tag refused after an epoch change',
        );
        // Wrong-purpose tag: a staff tag on a player route is an owner mismatch.
        const draftId = randomUUID();
        const wrongPurpose = await v1(
          apiOrigin,
          'PUT',
          `/api/web/v1/drafts/${draftId}`,
          { cookie, tag: third.staffTag, body: draftBody('web-e1-wp') },
        );
        assert.equal(wrongPurpose.status, 409);
        assert.equal((await draftRows(database, draftId)).length, 0);
        // Helper cleanup (scoped to both fixture users) runs before the helper closes.
      },
      { webE1Mode: 'plain' },
    );
  },
);

// ---------------------------------------------------------------- lab: C, D, E

type LabContext = Parameters<Parameters<typeof withAppIntegration>[0]>[0];

const scriptedOpeningTitle = scriptedOpeningPresentation.content.title;
const scriptedOpeningChoice = scriptedOpeningPresentation.interaction.options[0]
  ?.label as string;

/**
 * Provider-free story preparation through the actual guarded v1 routes. The
 * only fixture step is the existing scripted-opening Activity.
 */
async function startScriptedStory(ctx: LabContext, page: Page, label: string) {
  const { database, cookie, apiOrigin } = ctx;
  const api = apiOrigin as string;
  assert.ok(scriptedOpeningChoice, 'scripted opening presents a first choice');
  const { tag } = await bootstrapTag(api, cookie);
  const draftId = randomUUID();
  const openingId = randomUUID();
  const storyId = randomUUID();

  const saved = await v1(api, 'PUT', `/api/web/v1/drafts/${draftId}`, {
    cookie,
    tag,
    body: draftBody(label),
  });
  assert.equal(saved.status, 200, 'owned draft saved');

  const requested = await v1(
    api,
    'PUT',
    `/api/web/v1/drafts/${draftId}/openings/${openingId}`,
    { cookie, tag, body: { expectedRevision: 1 } },
  );
  assert.equal(requested.status, 202, 'scripted opening admitted');
  const admitted = openingPreviewSchema.parse(requested.json);
  assert.equal(admitted.id, openingId);
  assert.equal(admitted.mode, 'scripted');

  await createScriptedOpenings(database).complete(openingId);

  const latest = await v1(
    api,
    'GET',
    `/api/web/v1/drafts/${draftId}/openings/latest`,
    { cookie, tag },
  );
  assert.equal(latest.status, 200);
  const preview = latestOpeningSchema.parse(latest.json).preview;
  assert.ok(preview, 'latest opening exists');
  assert.equal(preview.id, openingId, 'exact opening identity');
  assert.equal(preview.state, 'succeeded');
  assert.equal(preview.isCurrent, true);
  assert.deepEqual(preview.candidate, scriptedOpeningPresentation);

  const started = await v1(api, 'PUT', `/api/web/v1/stories/${storyId}/start`, {
    cookie,
    tag,
    body: { candidateId: openingId, expectedDraftRevision: 1 },
  });
  assert.equal(started.status, 200, 'story started from the candidate');
  const snapshot = storySnapshotSchema.parse(started.json);
  assert.equal(snapshot.id, storyId);
  assert.equal(snapshot.revision, 1);
  assert.equal(snapshot.canRespond, true);
  assert.equal(snapshot.current.content.title, scriptedOpeningTitle);
  assert.ok(
    snapshot.current.interaction?.specification.kind === 'choice.v1' &&
      snapshot.current.interaction.specification.options.some(
        (option) => option.label === scriptedOpeningChoice,
      ),
    'actual generated choice is offered',
  );

  await page.goto(`${WEB_ORIGIN}/play/${storyId}`);
  await page
    .getByRole('heading', { name: scriptedOpeningTitle, exact: true, level: 1 })
    .waitFor();
  await page.getByRole('button', { name: scriptedOpeningChoice }).waitFor();
  return storyId;
}

async function replaceCookie(context: BrowserContext, cookieHeader: string) {
  await context.clearCookies();
  await context.addCookies(cookiesFromHeader(cookieHeader, WEB_ORIGIN));
}

async function installDigestLatch(context: BrowserContext) {
  await context.addInitScript(() => {
    type Latch = {
      armed: boolean;
      entered: boolean;
      release: (() => void) | null;
    };
    const latch: Latch = { armed: false, entered: false, release: null };
    (window as unknown as { __webE1Digest: Latch }).__webE1Digest = latch;
    const original = SubtleCrypto.prototype.digest;
    SubtleCrypto.prototype.digest = function (
      this: any,
      algorithm: AlgorithmIdentifier,
      data: BufferSource,
    ) {
      const name = typeof algorithm === 'string' ? algorithm : algorithm.name;
      if (latch.armed && /sha-256/i.test(name)) {
        latch.armed = false;
        latch.entered = true;
        return new Promise<ArrayBuffer>((resolve) => {
          latch.release = () => resolve(original.call(this, algorithm, data));
        });
      }
      return original.call(this, algorithm, data);
    };
  });
}

type CanaryReport = { docId: string; which: 'a' | 'b' };

/**
 * Mutation observer for the A/B canaries. When `reports` is given, every sighting is also pushed
 * through an exposed binding so evidence survives document replacement (a mismatch hard-navigates).
 */
async function installCanaryObserver(
  context: BrowserContext,
  canaries: { a: string; b: string },
  reports?: CanaryReport[],
) {
  if (reports) {
    await context.exposeFunction(
      '__webE1Report',
      (docId: string, which: string) => {
        reports.push({ docId, which: which === 'a' ? 'a' : 'b' });
      },
    );
  }
  await context.addInitScript((c: { a: string; b: string }) => {
    const seen = { a: false, b: false };
    const docId = Math.random().toString(36).slice(2);
    (window as unknown as { __webE1Doc: string }).__webE1Doc = docId;
    (window as unknown as { __webE1Seen: typeof seen }).__webE1Seen = seen;
    (window as unknown as { __webE1Reset: () => void }).__webE1Reset = () => {
      seen.a = false;
      seen.b = false;
    };
    const report = (which: 'a' | 'b') => {
      const bound = (window as any).__webE1Report;
      if (typeof bound === 'function') void bound(docId, which);
    };
    const scan = (node: Node) => {
      const text = node.textContent ?? '';
      if (text.includes(c.a)) {
        seen.a = true;
        report('a');
      }
      if (text.includes(c.b)) {
        seen.b = true;
        report('b');
      }
    };
    const start = () => {
      new MutationObserver((records: any) => {
        for (const record of records) record.addedNodes.forEach(scan);
      }).observe(document, { childList: true, subtree: true });
    };
    if (document.documentElement) start();
    else document.addEventListener('DOMContentLoaded', start, { once: true });
  }, canaries);
}

async function seenSince(page: Page) {
  return page.evaluate(
    () =>
      (window as unknown as { __webE1Seen: { a: boolean; b: boolean } })
        .__webE1Seen,
  );
}

function spawnNext(webPort: number): ChildProcess {
  return spawn(
    process.execPath,
    [
      'node_modules/next/dist/bin/next',
      'start',
      '--hostname',
      '127.0.0.1',
      '--port',
      String(webPort),
    ],
    {
      cwd: fileURLToPath(new URL('../../../../apps/web', import.meta.url)),
      env: { ...process.env, OFFSCREEN_WEB_PROFILE: 'local-compat' },
      stdio: 'ignore',
      windowsHide: true,
    },
  );
}

async function waitNextReady(web: ChildProcess) {
  for (let attempt = 0; attempt < 150; attempt++) {
    try {
      if ((await fetch(`${WEB_ORIGIN}/sign-in`)).ok) return;
    } catch {
      /* starting */
    }
    if (web.exitCode !== null) throw new Error('Web server exited');
    await delay(200);
  }
  throw new Error('Web server did not become ready');
}

async function groupC(ctx: LabContext, t: TestContext) {
  const { database, cookie, otherCookie, user, otherUser, apiOrigin, helpers } =
    ctx;
  assert.ok(apiOrigin);
  const api = apiOrigin as string;
  const aTitle = `web-e1-A-${randomUUID()}`;
  const bTitle = `web-e1-B-${randomUUID()}`;
  const draftA = randomUUID();
  const draftB = randomUUID();
  const created: string[] = [draftA, draftB];
  const tagA = (await bootstrapTag(api, cookie)).tag;
  const tagB = (await bootstrapTag(api, otherCookie)).tag;
  try {
    const saveA = await v1(api, 'PUT', `/api/web/v1/drafts/${draftA}`, {
      cookie,
      tag: tagA,
      body: draftBody(aTitle),
    });
    const saveB = await v1(api, 'PUT', `/api/web/v1/drafts/${draftB}`, {
      cookie: otherCookie,
      tag: tagB,
      body: draftBody(bTitle),
    });
    assert.ok(saveA.status < 300 && saveB.status < 300, 'real draft saves');
    assert.equal(
      (await draftRows(database, draftA))[0]?.['owner_id'],
      user.id,
    );
    assert.equal(
      (await draftRows(database, draftB))[0]?.['owner_id'],
      otherUser.id,
    );

    await t.test(
      'C1 SSR: authorized HTML carries the canary, anonymous/foreign do not',
      { timeout: GROUP_TIMEOUT },
      async () => {
        const html = async (cookieHeader?: string) =>
          (
            await fetch(`${WEB_ORIGIN}/stories`, {
              ...(cookieHeader ? { headers: { cookie: cookieHeader } } : {}),
              redirect: 'manual',
              signal: AbortSignal.timeout(FETCH_TIMEOUT),
            })
          ).text();
        const [ownerHtml, otherHtml, anonHtml] = await Promise.all([
          html(cookie),
          html(otherCookie),
          html(),
        ]);
        assert.ok(ownerHtml.includes(aTitle), 'owner A HTML has A canary');
        assert.ok(!ownerHtml.includes(bTitle), 'owner A HTML lacks B canary');
        assert.ok(otherHtml.includes(bTitle), 'owner B HTML has B canary');
        assert.ok(!otherHtml.includes(aTitle), 'owner B HTML lacks A canary');
        assert.ok(
          !anonHtml.includes(aTitle) && !anonHtml.includes(bTitle),
          'anonymous HTML has neither canary',
        );
        const token = cookie.slice(cookie.indexOf('=') + 1).split(';')[0] ?? '';
        assert.ok(
          token.length < 8 || !ownerHtml.includes(token),
          'HTML never serializes the session cookie value',
        );
      },
    );

    await t.test(
      'C2 fresh RSC under a replaced cookie never admits the mismatched private subtree',
      { timeout: GROUP_TIMEOUT },
      async () => {
        const reports: CanaryReport[] = [];
        await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
          await installCanaryObserver(
            context,
            { a: aTitle, b: bTitle },
            reports,
          );
          const page = await context.newPage();
          // The target /stories is never cached: the scenario starts directly on the
          // owned A draft and every Next prefetch of the target is refused. The one actual
          // non-prefetch RSC request is fetched for real (redirects disabled), its status and
          // body are captured, and exactly that response is fulfilled to the browser.
          const isFreshTargetRsc = (
            url: string,
            headers: Record<string, string>,
          ) =>
            new URL(url).pathname === '/stories' &&
            headers['rsc'] === '1' &&
            !headers['next-router-prefetch'];
          let refusedPrefetches = 0;
          let fetchedRsc: {
            method: string;
            status: number;
            body: string;
          } | null = null;
          await page.route(
            (url) => url.pathname === '/stories',
            async (route) => {
              const headers = route.request().headers();
              if (headers['next-router-prefetch']) {
                refusedPrefetches += 1;
                await route.abort();
                return;
              }
              if (isFreshTargetRsc(route.request().url(), headers)) {
                if (fetchedRsc) {
                  await route.continue();
                  return;
                }
                const actual = await route.fetch({ maxRedirects: 0 });
                fetchedRsc = {
                  method: route.request().method(),
                  status: actual.status(),
                  body: await actual.text(),
                };
                await route.fulfill({ response: actual });
                return;
              }
              await route.continue();
            },
          );
          await page.goto(`${WEB_ORIGIN}/stories/${draftA}`);
          const backLink = page.getByRole('link', {
            name: 'Back to your stories',
          });
          await backLink.waitFor({ timeout: BROWSER_WAIT });
          const retainedDocument = await page.evaluate(
            () => window.__webE1Doc as string,
          );
          assert.ok(retainedDocument, 'canary observer lives in the A document');

          await replaceCookie(context, otherCookie);
          await page.evaluate(() => window.__webE1Reset());
          reports.length = 0;
          const rscRequest = page.waitForRequest(
            (r) => isFreshTargetRsc(r.url(), r.headers()),
            { timeout: BROWSER_WAIT },
          );
          const rscResponse = page.waitForResponse(
            (r) => isFreshTargetRsc(r.url(), r.request().headers()),
            { timeout: BROWSER_WAIT },
          );
          await backLink.click(); // the real soft link, not page.goto
          const request = await rscRequest;
          const response = await rscResponse;
          const captured = fetchedRsc as {
            method: string;
            status: number;
            body: string;
          } | null;
          assert.ok(captured, 'the route handler fetched the actual RSC request');
          assert.equal(captured.method, 'GET');
          assert.equal(request.method(), 'GET');
          assert.equal(captured.status, 200, 'actual RSC response');
          assert.ok(
            captured.body.includes(bTitle),
            'the actual RSC response carries the positive B canary',
          );
          assert.ok(
            !captured.body.includes(aTitle),
            'the actual RSC response carries no A canary',
          );
          // Successful delivery to the real browser: the browser saw the same 200, the
          // transfer completed without failure and the delivered body is the captured body.
          assert.equal(response.status(), 200, 'browser received HTTP 200');
          assert.equal(
            await response.finished(),
            null,
            'RSC response delivered to the browser without transport failure',
          );
          assert.equal(request.failure(), null, 'RSC request did not fail');
          // The browser-side body is deliberately not compared with the captured text:
          // the two decodings may differ on charset (observed for an em dash) and a
          // raw RSC payload must never be dumped into an assertion failure. The exact
          // captured response was fulfilled, finished and positive/negative canaries hold.
          await delay(2000);
          // The mismatched B subtree is never admitted under the retained A shell,
          // and the old A subtree is not remounted either (reports persist across
          // any document replacement; a failed observer call is a test failure).
          assert.deepEqual(
            reports.filter((r) => r.docId === retainedDocument),
            [],
            `canary mounted in the retained document (refused prefetches: ${refusedPrefetches})`,
          );
          // Afterwards the fresh B document is positive and holds no A content.
          await page.getByText(bTitle).first().waitFor({ timeout: BROWSER_WAIT });
          assert.equal(await page.getByText(aTitle).count(), 0);
        });
      },
    );

    await t.test(
      'C2b cached history under a replaced cookie never mounts the other owner canary',
      { timeout: GROUP_TIMEOUT },
      async () => {
        const reports: CanaryReport[] = [];
        await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
          await installCanaryObserver(
            context,
            { a: aTitle, b: bTitle },
            reports,
          );
          const page = await context.newPage();
          await page.goto(`${WEB_ORIGIN}/stories/${draftA}`);
          await page
            .getByRole('link', { name: 'Back to your stories' })
            .waitFor({ timeout: BROWSER_WAIT });
          // B document becomes the current history entry.
          await replaceCookie(context, otherCookie);
          await page.goto(`${WEB_ORIGIN}/stories`);
          await page.getByText(bTitle).first().waitFor({ timeout: BROWSER_WAIT });
          // A cookie again, then history back to the cached A document.
          await replaceCookie(context, cookie);
          reports.length = 0;
          await page.evaluate(() => window.__webE1Reset());
          await page.goBack({ timeout: BROWSER_WAIT });
          await page.waitForURL(`**/stories/${draftA}`, {
            timeout: BROWSER_WAIT,
          });
          await delay(1500);
          assert.deepEqual(
            reports.filter((r) => r.which === 'b'),
            [],
            'B canary mounted under the A cookie after history back',
          );
          assert.equal(await page.getByText(bTitle).count(), 0);
        });
      },
    );

    await t.test(
      'C3 native renewal: one held actual refresh, coalesced wakes, resumed same tag, no loop (60s window)',
      { timeout: GROUP_TIMEOUT },
      async () => {
        const authContext = await ctx.auth.$context;
        const aging = await helpers.login({ userId: user.id });
        const now = Date.now();
        await authContext.internalAdapter.updateSession(aging.token, {
          expiresAt: new Date(now + 2 * 86_400_000),
          updatedAt: new Date(now - 2 * 86_400_000),
        });
        const agingCookie = requireCookie(aging.headers);
        const agingTag = (await bootstrapTag(api, agingCookie)).tag;
        const sessionExpiry = async () =>
          new Date(
            String(
              (
                await rows(
                  database,
                  'SELECT expires_at FROM session WHERE token = $1',
                  [aging.token],
                )
              )[0]?.['expires_at'],
            ),
          ).getTime();
        const expiryBefore = await sessionExpiry();
        await withBrowserSession(WEB_ORIGIN, agingCookie, async ({ context }) => {
          const page = await context.newPage();
          const hold = deferred();
          let refreshCount = 0;
          const refreshes: Array<{ status: number; clearsOrSets: boolean }> = [];
          await page.route('**/api/web/v1/session/refresh', async (route) => {
            refreshCount += 1;
            if (refreshCount > 1) {
              await route.continue();
              return;
            }
            const actual = await route.fetch();
            refreshes.push({
              status: actual.status(),
              clearsOrSets: actual
                .headersArray()
                .some((h) => h.name.toLowerCase() === 'set-cookie'),
            });
            await hold.promise;
            await route.fulfill({ response: actual }).catch(() => undefined);
          });
          let sequence = 0;
          const observations: Array<{
            status: number;
            tag: string | null;
            seq: number;
          }> = [];
          page.on('response', (response) => {
            if (new URL(response.url()).pathname === '/api/web/v1/me') {
              observations.push({
                status: response.status(),
                tag: response.headers()['x-offscreen-owner'] ?? null,
                seq: (sequence += 1),
              });
            }
          });
          // Document identity, not framenavigated: a unique sentinel per document (installed
          // before any navigation) plus every main-frame document request and load event.
          await page.addInitScript(() => {
            const w = window as unknown as { __c3Document?: string };
            w.__c3Document = `${Date.now().toString(36)}-${Math.random()
              .toString(36)
              .slice(2)}-${Math.random().toString(36).slice(2)}`;
          });
          const documentRequests: string[] = [];
          const frameNavigations: string[] = [];
          let loads = 0;
          page.on('request', (request) => {
            if (
              request.isNavigationRequest() &&
              request.frame() === page.mainFrame()
            ) {
              documentRequests.push(`${request.method()} ${request.url()}`);
            }
          });
          page.on('framenavigated', (frame) => {
            if (frame === page.mainFrame()) frameNavigations.push(frame.url());
          });
          page.on('load', () => {
            loads += 1;
          });
          const documentId = () =>
            page.evaluate(
              () =>
                (window as unknown as { __c3Document?: string }).__c3Document ??
                null,
            );
          const replacementReport = () =>
            `main-frame document requests=${JSON.stringify(documentRequests)} loads=${loads} frame navigations=${JSON.stringify(frameNavigations)}`;
          let initialDocument: string | null = null;
          const wake = () =>
            page.evaluate(() => {
              for (let i = 0; i < 4; i += 1) {
                window.dispatchEvent(new Event('focus'));
                document.dispatchEvent(new Event('visibilitychange'));
                window.dispatchEvent(new Event('pageshow'));
              }
            });
          try {
            await page.goto(`${WEB_ORIGIN}/stories`);
            initialDocument = await documentId();
            assert.ok(initialDocument, 'initial document carries the sentinel');
            assert.equal(documentRequests.length, 1, 'one initial document request');
            assert.equal(loads, 1, 'one initial load');
            await waitUntil(
              () => refreshes.length === 1,
              BROWSER_WAIT,
              'the actual refresh response',
            );
            assert.equal(refreshCount, 1, 'exactly one actual refresh started');
            const observedBeforeHold = observations.length;
            await wake(); // repeated wake events while the actual response is held
            await delay(1000);
            assert.equal(refreshCount, 1, 'held refresh coalesces every wake event');
            assert.equal(
              observations.length,
              observedBeforeHold,
              'no observation or second flight while the renewal is held',
            );
          } finally {
            hold.resolve(); // latch always released
          }
          await waitUntil(
            () => observations.some((o) => o.status === 200),
            BROWSER_WAIT,
            'same-tag observational bootstrap after the refresh',
          );
          assert.equal(refreshes.length, 1);
          assert.equal(refreshes[0]?.status, 200, 'actual refresh succeeded');
          assert.ok(refreshes[0]?.clearsOrSets, 'actual refresh set native cookies');
          const observed = observations.find((o) => o.status === 200);
          assert.equal(observed?.tag, agingTag, 'same-tag observation');
          await page.getByText(aTitle).first().waitFor({ timeout: BROWSER_WAIT });
          await waitUntil(
            async () => (await sessionExpiry()) > expiryBefore,
            BROWSER_WAIT,
            'increased native session expiry',
          );
          assert.equal(
            await documentId(),
            initialDocument,
            `initial document replaced after renewal (${replacementReport()})`,
          );
          assert.equal(documentRequests.length, 1, replacementReport());
          assert.equal(loads, 1, replacementReport());
          // Wake events after settlement observe only; they never start a second refresh.
          await wake();
          await delay(1000);
          assert.equal(refreshCount, 1, 'cooldown: wake after settlement is observation only');
          await delay(61_000);
          assert.equal(refreshCount, 1, 'exactly one refresh over the 60s window');
          assert.equal(
            await documentId(),
            initialDocument,
            `initial document replaced during the 60s window (${replacementReport()})`,
          );
          assert.equal(documentRequests.length, 1, replacementReport());
          assert.equal(loads, 1, replacementReport());
          const cookies = await context.cookies(WEB_ORIGIN);
          assert.ok(
            cookies.some((c) => /session_token/.test(c.name)),
            'browser jar still holds the native session cookie',
          );
        });
      },
    );
  } finally {
    await deleteDrafts(database, created);
  }
}

async function groupD(ctx: LabContext, t: TestContext) {
  const { database, cookie, otherCookie, user, apiOrigin, helpers } = ctx;
  const api = apiOrigin as string;
  const receiptFor = async (
    storyId: string,
    operationId: string,
    cookieHeader: string,
    tag: string,
  ) =>
    v1(
      api,
      'GET',
      `/api/web/v1/stories/${storyId}/resolutions/${operationId}/receipt`,
      { cookie: cookieHeader, tag },
    );
  const resolutionCount = async (storyId: string) =>
    Number(
      (
        await rows(
          database,
          'SELECT count(*)::int AS count FROM story_resolution WHERE story_id = $1',
          [storyId],
        )
      )[0]?.['count'],
    );

  await t.test(
    'D1 digest latch: replaced actual identity before dispatch has zero effect',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const a2Login = await helpers.login({ userId: user.id });
      const a2Cookie = requireCookie(a2Login.headers);
      for (const replacement of [a2Cookie, otherCookie]) {
        await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
          await installDigestLatch(context);
          const page = await context.newPage();
          const puts: Array<{ path: string; status: number | null }> = [];
          page.on('response', (response) => {
            const request = response.request();
            if (
              request.method() === 'PUT' &&
              /\/api\/web\/v1\/stories\/[^/]+\/resolutions\//.test(
                request.url(),
              )
            ) {
              puts.push({
                path: new URL(request.url()).pathname,
                status: response.status(),
              });
            }
          });
          const storyId = await startScriptedStory(
            ctx,
            page,
            `web-e1-D-${randomUUID()}`,
          );
          const before = await resolutionCount(storyId);
          await page.evaluate(() => {
            (
              window as unknown as { __webE1Digest: { armed: boolean } }
            ).__webE1Digest.armed = true;
          });
          await page
            .getByRole('button', { name: scriptedOpeningChoice })
            .click();
          await page.waitForFunction(
            () =>
              (window as unknown as { __webE1Digest: { entered: boolean } })
                .__webE1Digest.entered,
            undefined,
            { timeout: 10_000 },
          );
          await replaceCookie(context, replacement);
          await page.evaluate(() => {
            (
              window as unknown as {
                __webE1Digest: { release: (() => void) | null };
              }
            ).__webE1Digest.release?.();
          });
          await delay(3000);
          for (const put of puts) {
            assert.ok(
              put.status === 409,
              'a dispatched post-transition operation must be denied 409',
            );
          }
          assert.equal(
            await resolutionCount(storyId),
            before,
            'no resolution effect for the replaced identity',
          );
          for (const put of puts) {
            const op = put.path.split('/').at(-1) ?? '';
            const ownerTag = (await bootstrapTag(api, cookie)).tag;
            const receipt = await receiptFor(storyId, op, cookie, ownerTag);
            assert.equal(receipt.status, 404);
          }
        });
      }
    },
  );

  await t.test(
    'D2 unchanged owner: 202 pending, receipt, same frozen retry same UUID/digest',
    { timeout: GROUP_TIMEOUT },
    async () => {
      await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
        const page = await context.newPage();
        const observed = deferred<{
          path: string;
          body: string;
          status: number;
        }>();
        page.on('response', (response) => {
          const request = response.request();
          if (
            request.method() === 'PUT' &&
            /\/api\/web\/v1\/stories\/[^/]+\/resolutions\//.test(request.url())
          ) {
            observed.resolve({
              path: new URL(request.url()).pathname,
              body: request.postData() ?? '',
              status: response.status(),
            });
          }
        });
        const storyId = await startScriptedStory(
          ctx,
          page,
          `web-e1-D2-${randomUUID()}`,
        );
        await page.getByRole('button', { name: scriptedOpeningChoice }).click();
        const put = await Promise.race([
          observed.promise,
          delay(BROWSER_WAIT).then(() => null),
        ]);
        assert.ok(put, 'browser dispatched the resolution PUT');
        assert.equal(put.status, 202, 'actual admission is HTTP 202');
        const operationId = put.path.split('/').at(-1) ?? '';
        const ownerTag = (await bootstrapTag(api, cookie)).tag;
        const receipt = await receiptFor(
          storyId,
          operationId,
          cookie,
          ownerTag,
        );
        assert.equal(receipt.status, 200);
        const admittedReceipt = resolutionOperationReceiptSchema.parse(
          receipt.json,
        );
        assert.equal(admittedReceipt.operationId, operationId);
        assert.equal(admittedReceipt.storyId, storyId);
        assert.ok(
          admittedReceipt.state === 'admitted' ||
            admittedReceipt.state === 'processing',
          'resolution is pending, not settled',
        );
        assert.equal(
          admittedReceipt.requestDigest,
          sha256Hex(
            canonicalResolutionRequestJson(
              JSON.parse(put.body) as {
                expectedRevision: number;
                submission: unknown;
              },
            ),
          ),
          'receipt digest is the digest of the exact browser body',
        );
        const admittedRows = await rows(
          database,
          `SELECT r.generation_id, r.operation_id, g.state
             FROM story_resolution r JOIN generation g ON g.id = r.generation_id
            WHERE r.story_id = $1`,
          [storyId],
        );
        assert.equal(admittedRows.length, 1, 'single persisted operation');
        assert.equal(admittedRows[0]?.['operation_id'], operationId);
        assert.equal(admittedRows[0]?.['state'], 'pending');
        const generationId = String(admittedRows[0]?.['generation_id']);
        const count = await resolutionCount(storyId);
        assert.equal(count, 1);
        // Explicit same frozen retry: same UUID path, identical body.
        const retry = await v1(api, 'PUT', put.path, {
          cookie,
          tag: ownerTag,
          rawBody: put.body,
        });
        assert.ok(retry.status < 300, 'frozen retry is accepted');
        assert.equal(
          await resolutionCount(storyId),
          1,
          'frozen retry creates no second operation',
        );
        const retried = resolutionOperationReceiptSchema.parse(
          (await receiptFor(storyId, operationId, cookie, ownerTag)).json,
        );
        assert.equal(retried.requestDigest, admittedReceipt.requestDigest);

        // Provider-free settlement of the admitted operation (no Temporal).
        await createScriptedContinuations(database).complete(generationId);
        const settled = resolutionOperationReceiptSchema.parse(
          (await receiptFor(storyId, operationId, cookie, ownerTag)).json,
        );
        assert.equal(settled.state, 'settled');
        assert.equal(settled.requestDigest, admittedReceipt.requestDigest);
        const after = await v1(api, 'GET', `/api/web/v1/stories/${storyId}`, {
          cookie,
          tag: ownerTag,
        });
        assert.equal(after.status, 200);
        const afterSnapshot = storySnapshotSchema.parse(after.json);
        assert.equal(afterSnapshot.revision, 2);
        assert.equal(
          afterSnapshot.current.content.title,
          scriptedTimedContinuation.content.title,
        );
        assert.equal(await resolutionCount(storyId), 1);
      });
    },
  );

  await t.test(
    'D3 held late response: replaced identity, intent pointer bytes unchanged',
    { timeout: GROUP_TIMEOUT },
    async () => {
      await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
        // Per-document sentinel and stream registry, installed before any navigation.
        await context.addInitScript(() => {
          const w = window as unknown as {
            __d3Document?: string;
            __d3Streams?: Array<{ readyState: number }>;
          };
          w.__d3Document = `${Date.now().toString(36)}-${Math.random()
            .toString(36)
            .slice(2)}-${Math.random().toString(36).slice(2)}`;
          const streams: Array<{ readyState: number }> = [];
          w.__d3Streams = streams;
          const holder = window as unknown as {
            EventSource: new (url: string | URL, init?: unknown) => { readyState: number };
          };
          const Native = holder.EventSource;
          holder.EventSource = class extends Native {
            constructor(url: string | URL, init?: unknown) {
              super(url, init);
              streams.push(this);
            }
          };
        });
        const page = await context.newPage();
        const gate = deferred(); // holds the actual resolution PUT response
        const release = deferred(); // holds the owner-change observation
        let putFetched = false;
        let putStatus: number | null = null;
        let putRequest: import('playwright').Request | null = null;
        let putFulfillError: string | null = null;
        let released = false;
        const putOutcome = deferred<{ kind: 'finished' | 'failed'; failure: string | null }>();
        page.on('requestfinished', (request) => {
          if (request === putRequest) {
            putOutcome.resolve({ kind: 'finished', failure: request.failure()?.errorText ?? null });
          }
        });
        page.on('requestfailed', (request) => {
          if (request === putRequest) {
            putOutcome.resolve({ kind: 'failed', failure: request.failure()?.errorText ?? 'unknown' });
          }
        });
        await page.route(
          /\/api\/web\/v1\/stories\/[^/]+\/resolutions\/[^/]+$/,
          async (route) => {
            if (route.request().method() !== 'PUT') {
              await route.continue();
              return;
            }
            putRequest = route.request();
            const response = await route.fetch();
            putStatus = response.status();
            putFetched = true;
            await gate.promise;
            if (released) {
              await route
                .fulfill({ response })
                .catch((error: unknown) => {
                  putFulfillError = String(error);
                });
            } else {
              await route.abort();
            }
          },
        );
        // The expected-tag observational bootstrap triggered by the owner-change wake.
        let observationArmed = false;
        let observationHeld = false;
        let observationReleased = false;
        const documentRequests: string[] = [];
        page.on('request', (request) => {
          if (
            request.isNavigationRequest() &&
            request.frame() === page.mainFrame()
          ) {
            documentRequests.push(`${request.method()} ${request.url()}`);
          }
        });
        await page.route('**/api/web/v1/me', async (route) => {
          if (!observationArmed) {
            await route.continue();
            return;
          }
          observationArmed = false;
          observationHeld = true;
          await release.promise;
          if (observationReleased) await route.continue().catch(() => undefined);
          else await route.abort().catch(() => undefined);
        });
        const documentId = () =>
          page.evaluate(
            () =>
              (window as unknown as { __d3Document?: string }).__d3Document ??
              null,
          );
        try {
          const storyId = await startScriptedStory(
            ctx,
            page,
            `web-e1-D3-${randomUUID()}`,
          );
          await page
            .getByRole('button', { name: scriptedOpeningChoice })
            .click();
          await waitUntil(
            () => putFetched,
            10_000,
            'the actual resolution response retained behind the latch',
          );
          assert.equal(putStatus, 202, 'held response is the genuine admitted HTTP 202');
          const originalDocument = await documentId();
          assert.ok(originalDocument, 'original document carries the sentinel');
          const intentPrefix = 'offscreen:resolution-intent:v1:';
          // Original valid envelope from the real viewer/story key (never logged).
          const original = await page.evaluate(
            ({ prefix, storyId: id }) => {
              const key = Object.keys(sessionStorage).find(
                (k) => k.startsWith(prefix) && k.endsWith(`:${id}`),
              );
              return key
                ? { key, value: sessionStorage.getItem(key) ?? '' }
                : null;
            },
            { prefix: intentPrefix, storyId },
          );
          assert.ok(original?.value, 'original intent envelope captured');

          // Owner change plus wake; hold the resulting observation so the old activation
          // is provably suspended in the original document before anything else happens.
          await replaceCookie(context, otherCookie);
          observationArmed = true;
          await page.evaluate(() => {
            window.dispatchEvent(new Event('focus'));
            window.dispatchEvent(new Event('pageshow'));
          });
          await waitUntil(
            () => observationHeld,
            BROWSER_WAIT,
            'the owner-change wake to start the held observation',
          );
          await waitUntil(
            () =>
              page.evaluate(() => {
                const streams =
                  (window as unknown as { __d3Streams?: Array<{ readyState: number }> })
                    .__d3Streams ?? [];
                return streams.length > 0 && streams.every((s) => s.readyState === 2);
              }),
            BROWSER_WAIT,
            'the old activation to suspend (every EventSource closed)',
          );
          assert.equal(
            await documentId(),
            originalDocument,
            'still the original document while the observation is held',
          );
          assert.equal(documentRequests.length, 1, 'no navigation before the observation resolves');

          // Distinct newer valid envelope at the SAME real viewer/story key.
          const newer = await page.evaluate(
            ({ prefix, storyId: id, originalValue }) => {
              const key = Object.keys(sessionStorage).find(
                (k) => k.startsWith(prefix) && k.endsWith(`:${id}`),
              );
              if (!key) return null;
              const value = JSON.parse(
                sessionStorage.getItem(key) ?? originalValue,
              );
              const operationId = crypto.randomUUID();
              const replacement = JSON.stringify({
                version: value.version,
                kind: value.kind,
                viewerId: value.viewerId,
                storyId: value.storyId,
                operationId,
                endpoint: `/api/stories/${value.storyId}/resolutions/${operationId}`,
                body: value.body,
                requestDigest: value.requestDigest,
                createdAt: value.createdAt + 1,
              });
              sessionStorage.setItem(key, replacement);
              return {
                key,
                replacement,
                originalOperationId: value.operationId,
              };
            },
            { prefix: intentPrefix, storyId, originalValue: original.value },
          );
          assert.ok(newer, 'real viewer/story intent key exists');
          assert.ok(newer.key === original.key, 'same storage key');
          assert.ok(
            JSON.parse(newer.replacement).operationId !==
              newer.originalOperationId,
            'newer envelope has a fresh operationId',
          );
          const readKey = (key: string) =>
            page.evaluate((k) => sessionStorage.getItem(k), key);
          assert.ok(
            (await readKey(newer.key)) === newer.replacement,
            'newer envelope seeded',
          );

          // Release the stale 202 while the activation is suspended and the observation held.
          released = true;
          gate.resolve();
          const outcome = await Promise.race([
            putOutcome.promise,
            delay(BROWSER_WAIT).then(() => null),
          ]);
          assert.ok(outcome, 'the held response reached a transport outcome');
          // Either outcome is permitted (QUALIFICATION-FIXTURES section D): successful
          // delivery with no transport failure, or the protective cancellation that
          // web-transport's fence.onSuspend abort registration performs after the
          // established owner suspension, observed specifically as net::ERR_ABORTED.
          // Any other transport failure is a defect.
          const delivered =
            outcome.kind === 'finished' &&
            outcome.failure === null &&
            putFulfillError === null;
          const cancelled =
            outcome.kind === 'failed' && outcome.failure === 'net::ERR_ABORTED';
          assert.ok(
            delivered || cancelled,
            `stale 202 must be delivered or protectively cancelled; got ${outcome.kind} (${outcome.failure ?? 'no failure'})`,
          );
          t.diagnostic(
            `D3 stale 202 outcome: ${delivered ? 'delivered' : 'protective cancellation (net::ERR_ABORTED)'}`,
          );
          // Flush several browser macrotasks so any stale completion handler has run.
          await page.evaluate(
            () =>
              new Promise<void>((resolve) => {
                let turns = 0;
                const step = () => {
                  turns += 1;
                  if (turns >= 5) resolve();
                  else setTimeout(step, 0);
                };
                setTimeout(step, 0);
              }),
          );
          assert.equal(await documentId(), originalDocument, 'document unchanged after delivery');
          assert.ok(
            (await readKey(newer.key)) === newer.replacement,
            'newer exact intent pointer byte-for-byte unchanged by the delivered stale completion',
          );

          // Now release the observation: genuine owner-change handling and navigation.
          observationReleased = true;
          release.resolve();
          await waitUntil(
            () => documentRequests.length > 1,
            BROWSER_WAIT,
            'the replacement document request',
          );
          await page.waitForLoadState('load');
          // Settle: no further main-frame document request for a quiet interval.
          let settledCount = -1;
          await waitUntil(
            async () => {
              const count = documentRequests.length;
              await delay(1500);
              const stable = count === documentRequests.length && count === settledCount;
              settledCount = count;
              return stable;
            },
            BROWSER_WAIT,
            'the replacement document to settle',
          );
          await page.waitForLoadState('load');
          const replacementDocument = await documentId();
          assert.ok(replacementDocument, 'replacement document carries the sentinel');
          assert.notEqual(replacementDocument, originalDocument, 'document was replaced');
          assert.ok(
            (await readKey(newer.key)) === newer.replacement,
            'newer exact intent pointer byte-for-byte preserved in the replacement document',
          );
          // API-side custody: the genuine admitted receipt and exactly one persisted
          // operation; the stale completion neither resent nor created a second one.
          const originalOperationId = String(
            new URL(putRequest!.url()).pathname.split('/').at(-1),
          );
          assert.equal(originalOperationId, newer.originalOperationId);
          const d3Receipt = await receiptFor(
            storyId,
            originalOperationId,
            cookie,
            (await bootstrapTag(api, cookie)).tag,
          );
          assert.equal(d3Receipt.status, 200, 'admitted operation receipt');
          const d3Admitted = resolutionOperationReceiptSchema.parse(d3Receipt.json);
          assert.equal(d3Admitted.operationId, originalOperationId);
          assert.equal(d3Admitted.storyId, storyId);
          assert.equal(
            await resolutionCount(storyId),
            1,
            'exactly one persisted operation, no blind resend',
          );
        } finally {
          released = false;
          observationReleased = false;
          gate.resolve();
          release.resolve();
        }
      });
    },
  );
}

async function readSseUntilEnd(
  response: Response,
  timeoutMs: number,
  onEvent?: (value: unknown) => void,
) {
  assert.ok(response.body, 'SSE response has a body');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const deadline = Date.now() + timeoutMs;
  try {
    while (Date.now() < deadline) {
      const result = await Promise.race([
        reader.read(),
        delay(Math.max(1, deadline - Date.now())).then(() => 'timeout' as const),
      ]);
      if (result === 'timeout') return 'open' as const;
      if (result.done) return 'closed' as const;
      buffer += decoder.decode(result.value, { stream: true });
      const blocks = buffer.split('\n\n');
      buffer = blocks.pop() ?? '';
      for (const block of blocks) {
        const lines = block.split('\n');
        const data = lines.find((l) => l.startsWith('data:'));
        if (!data || lines.some((l) => l.includes('heartbeat'))) continue;
        onEvent?.(JSON.parse(data.slice(5).trim()));
        return 'event' as const;
      }
    }
    return 'open' as const;
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

async function groupE(ctx: LabContext, t: TestContext) {
  const { database, cookie, otherCookie, user, apiOrigin, helpers, auth } = ctx;
  const api = apiOrigin as string;
  const tagA = (await bootstrapTag(api, cookie)).tag;
  const tagB = (await bootstrapTag(api, otherCookie)).tag;
  const storyId = randomUUID();
  const chamber = await fetch(`${api}/api/stories/${storyId}/chamber`, {
    method: 'PUT',
    headers: {
      cookie,
      origin: WEB_ORIGIN,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ scenario: 'chamber.v2' }),
    signal: AbortSignal.timeout(FETCH_TIMEOUT),
  });
  assert.equal(chamber.status, 200);
  const streamUrl = (tag?: string, repeat = 1) => {
    const params = Array.from({ length: repeat }, () =>
      tag === undefined ? '' : `ownerTag=${encodeURIComponent(tag)}`,
    )
      .filter(Boolean)
      .join('&');
    return `${api}/api/web/v1/stories/${storyId}/updates${params ? `?${params}` : ''}`;
  };
  const open = (url: string, cookieHeader: string) =>
    fetch(url, {
      headers: {
        cookie: cookieHeader,
        accept: 'text/event-stream',
        'x-offscreen-web-protocol': '1',
      },
    });

  await t.test(
    'E1 stream: hint-only event with one encoded tag, reject duplicate/missing/wrong',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const snapshotResponse = await v1(
        api,
        'GET',
        `/api/web/v1/stories/${storyId}`,
        { cookie, tag: tagA },
      );
      assert.equal(snapshotResponse.status, 200);
      const snapshot = storySnapshotSchema.parse(snapshotResponse.json);
      const next = snapshot.viewVersion + 1;
      const stream = await open(streamUrl(tagA), cookie);
      assert.equal(stream.status, 200);
      assert.match(
        stream.headers.get('content-type') ?? '',
        /text\/event-stream/i,
      );
      let hint: unknown;
      const reading = readSseUntilEnd(stream, 10_000, (v) => {
        hint = v;
      });
      await database.db.transaction(async (tx) => {
        await incrementStoryViewVersion(tx, { storyId, viewVersion: next });
      });
      assert.equal(await reading, 'event');
      const parsed = storyUpdateHintSchema.parse(hint);
      assert.equal(parsed.storyId, storyId);
      assert.equal(parsed.viewVersion, next);
      assert.ok(
        !('paragraphs' in (parsed as object)),
        'hint carries no private content',
      );
      const reconciled = await v1(
        api,
        'GET',
        `/api/web/v1/stories/${storyId}`,
        {
          cookie,
          tag: tagA,
        },
      );
      assert.equal(reconciled.status, 200);
      assert.equal(
        storySnapshotSchema.parse(reconciled.json).viewVersion,
        next,
      );

      const duplicate = await open(streamUrl(tagA, 2), cookie);
      assert.ok(
        [400, 404].includes(duplicate.status),
        'duplicate ownerTag refused',
      );
      await duplicate.body?.cancel().catch(() => undefined);
      const missing = await open(streamUrl(), cookie);
      assert.equal(missing.status, 428);
      await missing.body?.cancel().catch(() => undefined);
      const wrong = await open(streamUrl(tagB), cookie);
      assert.equal(wrong.status, 409);
      await wrong.body?.cancel().catch(() => undefined);
    },
  );

  await t.test(
    'E2 stream closes after actual native session invalidation (<=30s)',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const login = await helpers.login({ userId: user.id });
      const sessionCookie = requireCookie(login.headers);
      const sessionTag = (await bootstrapTag(api, sessionCookie)).tag;
      const stream = await open(streamUrl(sessionTag), sessionCookie);
      assert.equal(stream.status, 200);
      const reading = readSseUntilEnd(stream, 30_000);
      await (
        await auth.$context
      ).internalAdapter.updateSession(login.token, {
        expiresAt: new Date(0),
      });
      // Independent server-side proof: the original cookie is now unauthenticated.
      const revoked = await v1(api, 'GET', '/api/web/v1/me', {
        cookie: sessionCookie,
      });
      assert.equal(
        revoked.status,
        401,
        'invalidated session is unauthenticated',
      );
      assert.equal(
        revoked.tag,
        null,
        'no owner tag for an invalidated session',
      );
      // Existing deadline; only server-side closure counts (no cancel, no event).
      assert.equal(await reading, 'closed');
    },
  );

  await t.test(
    'E3 diagnostics: captured API output has no cookie, tag or private title',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const cookieValue =
        cookie.slice(cookie.indexOf('=') + 1).split(';')[0] ?? '';
      const secrets = [cookieValue, tagA, tagB, 'The Quiet Chamber'].filter(
        (value) => value.length > 0,
      );
      const detect = (text: string) =>
        secrets.some(
          (secret) =>
            text.includes(secret) || text.includes(encodeURIComponent(secret)),
        );
      for (const secret of secrets) {
        assert.ok(
          detect(`isolated ${secret} buffer`) &&
            detect(`isolated ${encodeURIComponent(secret)} buffer`),
          'detector positive control',
        );
      }
      assert.ok(ctx.capturedOutput, 'output capture is installed');
      const output = (ctx.capturedOutput as () => string)();
      assert.ok(!detect(output), 'captured API diagnostics carry no secret');
    },
  );
}

async function cleanupAdminRows(database: Database, authUserIds: string[]) {
  const run = (sql: string) =>
    database.db.$client.query(sql, [authUserIds]) as Promise<unknown>;
  await run(`DELETE FROM admin_case_link WHERE case_id IN (
       SELECT id FROM admin_case WHERE created_by_staff_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       ) OR assigned_staff_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       ))`);
  await run(`DELETE FROM admin_case WHERE created_by_staff_id IN (
       SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
     ) OR assigned_staff_id IN (
       SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
     )`);
  await run(`DELETE FROM admin_audit_event WHERE auth_user_id = ANY($1::text[])
       OR staff_principal_id IN (
         SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
       )`);
  await run(`DELETE FROM admin_staff_session WHERE staff_principal_id IN (
       SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
     )`);
  await run(`DELETE FROM admin_capability_assignment WHERE staff_principal_id IN (
       SELECT id FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])
     )`);
  await run(
    `DELETE FROM admin_staff_principal WHERE auth_user_id = ANY($1::text[])`,
  );
}

/** Focused G03 browser specimens: actual sign-out, isolated staff contexts, EventSource suspension. */
async function groupF(ctx: LabContext, t: TestContext) {
  const { database, cookie, otherCookie, user, apiOrigin, helpers } = ctx;
  const api = apiOrigin as string;

  await t.test(
    'F1 two-tab SignOutButton revokes the real cookie and refuses sibling private content',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const login = await helpers.login({ userId: user.id });
      const sessionCookie = requireCookie(login.headers);
      const cookieName = sessionCookie.slice(0, sessionCookie.indexOf('='));
      const sessionTag = (await bootstrapTag(api, sessionCookie)).tag;
      const title = `web-e1-F1-${randomUUID()}`;
      const draftId = randomUUID();
      try {
        const saved = await v1(api, 'PUT', `/api/web/v1/drafts/${draftId}`, {
          cookie: sessionCookie,
          tag: sessionTag,
          body: draftBody(title),
        });
        assert.equal(saved.status, 200, 'owned draft saved under the fresh session');
        await withBrowserSession(WEB_ORIGIN, sessionCookie, async ({ context }) => {
          const tab1 = await context.newPage();
          const tab2 = await context.newPage();
          await Promise.all([
            tab1.goto(`${WEB_ORIGIN}/stories`),
            tab2.goto(`${WEB_ORIGIN}/stories`),
          ]);
          await Promise.all([
            tab1.getByText(title).first().waitFor({ timeout: BROWSER_WAIT }),
            tab2.getByText(title).first().waitFor({ timeout: BROWSER_WAIT }),
          ]);
          assert.ok(
            (await context.cookies(WEB_ORIGIN)).some((c) => c.name === cookieName),
            'shared jar holds the session cookie before sign-out',
          );
          const signOutResponse = tab1.waitForResponse(
            (r) =>
              r.request().method() === 'POST' &&
              new URL(r.url()).pathname === '/api/web/v1/session/sign-out',
            { timeout: BROWSER_WAIT },
          );
          await tab1.getByRole('button', { name: 'Sign out' }).click();
          const signedOut = await signOutResponse;
          assert.ok(
            [200, 204].includes(signedOut.status()),
            `actual sign-out status ${signedOut.status()}`,
          );
          const clearing = (await signedOut.headersArray()).filter(
              (h) =>
                h.name.toLowerCase() === 'set-cookie' &&
                h.value.startsWith(`${cookieName}=`),
            );
          assert.ok(clearing.length >= 1, 'individual clearing Set-Cookie');
          // Real revocation: browser jar, native session row and the server's view of the old cookie.
          await waitUntil(
            async () =>
              !(await context.cookies(WEB_ORIGIN)).some(
                (c) => c.name === cookieName && c.value !== '',
              ),
            BROWSER_WAIT,
            'session cookie cleared from the browser jar',
          );
          assert.equal(
            (
              await rows(database, 'SELECT id FROM session WHERE token = $1', [
                login.token,
              ])
            ).length,
            0,
            'native session row is revoked',
          );
          const revoked = await v1(api, 'GET', '/api/web/v1/me', {
            cookie: sessionCookie,
          });
          assert.equal(revoked.status, 401);
          assert.equal(revoked.tag, null);
          await tab1.waitForURL((url) => url.pathname !== '/stories', {
            timeout: BROWSER_WAIT,
          });
          // Sibling tab: its private content is refused and it leaves the private page.
          await tab2.waitForURL((url) => /\/sign-in/.test(url.pathname), {
            timeout: BROWSER_WAIT,
          });
          assert.equal(await tab2.getByText(title).count(), 0);
          const stale = await fetch(`${WEB_ORIGIN}/stories`, {
            headers: { cookie: sessionCookie },
            redirect: 'manual',
            signal: AbortSignal.timeout(FETCH_TIMEOUT),
          });
          assert.equal(stale.status, 307);
          assert.ok(!(await stale.text()).includes(title));
        });
      } finally {
        await deleteDrafts(database, [draftId]);
      }
    },
  );

  await t.test(
    'F2 isolated staff-cookie contexts: authorized positive and wrong-base refusal',
    { timeout: GROUP_TIMEOUT },
    async () => {
      try {
        const boot = await bootstrapAdminStaff(database, {
          authUserId: user.id,
          environment: 'local',
          actorLabel: 'web-e1-g03',
        });
        await database.db.$client.query(
          `UPDATE admin_capability_assignment SET scope = $2::jsonb WHERE id = $1`,
          [
            boot.assignmentId,
            JSON.stringify({ environments: ['local'], playerIds: [user.id] }),
          ],
        );
        const player = await bootstrapTag(api, cookie);
        const enter = await v1(api, 'POST', '/api/web/v1/admin/session/enter', {
          cookie,
          tag: player.tag,
        });
        assert.equal(enter.status, 200);
        const admin = adminCookieFrom(enter);
        assert.ok(admin && enter.tag, 'enter yields an admin cookie and a staff tag');
        const staffTag = enter.tag as string;
        const staffCookie = `${cookie}; ${admin}`;
        const wrongBase = `${otherCookie}; ${admin}`;

        // Wire level: authorized positive and wrong-base refusal.
        const positive = await v1(api, 'GET', '/api/web/v1/admin/me', {
          cookie: staffCookie,
          tag: staffTag,
        });
        assert.equal(positive.status, 200);
        assert.equal(positive.tag, staffTag);
        const refused = await v1(api, 'GET', '/api/web/v1/admin/me', {
          cookie: wrongBase,
          tag: staffTag,
        });
        assert.ok(refused.status >= 400, 'wrong base cookie refused');
        assert.equal(refused.tag, null);

        // Browser level: two isolated contexts, one jar each, independent outcomes.
        await withBrowserSession(WEB_ORIGIN, staffCookie, async ({ browser, context }) => {
          const wrongContext = await browser.newContext();
          try {
            await wrongContext.addCookies(cookiesFromHeader(wrongBase, WEB_ORIGIN));
            const positivePage = await context.newPage();
            const wrongPage = await wrongContext.newPage();
            await positivePage.goto(`${WEB_ORIGIN}/control`, {
              waitUntil: 'domcontentloaded',
            });
            await positivePage
              .getByRole('heading', { name: 'Command overview' })
              .waitFor({ timeout: BROWSER_WAIT });
            await positivePage
              .getByRole('link', { name: 'Player 360 lookup' })
              .waitFor({ timeout: BROWSER_WAIT });
            await wrongPage.goto(`${WEB_ORIGIN}/control`, {
              waitUntil: 'domcontentloaded',
            });
            await wrongPage.waitForURL(
              (url) => url.pathname !== '/control',
              { timeout: BROWSER_WAIT },
            );
            assert.ok(
              /\/control\/enter|\/sign-in/.test(new URL(wrongPage.url()).pathname),
              `wrong base lands on enter or sign-in, got ${wrongPage.url()}`,
            );
            assert.equal(
              await wrongPage
                .getByRole('heading', { name: 'Command overview' })
                .count(),
              0,
              'wrong base cookie never shows the staff overview',
            );
            // Isolation: the refused context did not disturb the authorized one.
            await positivePage.reload({ waitUntil: 'domcontentloaded' });
            await positivePage
              .getByRole('heading', { name: 'Command overview' })
              .waitFor({ timeout: BROWSER_WAIT });
            const jarOf = async (c: BrowserContext) =>
              JSON.stringify(
                (await c.cookies(WEB_ORIGIN)).map((x) => [x.name, x.value]).sort(),
              );
            assert.notEqual(await jarOf(context), await jarOf(wrongContext));
          } finally {
            await wrongContext.close();
          }
        });
      } finally {
        await cleanupAdminRows(database, [user.id]);
      }
    },
  );

  await t.test(
    'F3 browser EventSource suspends on wake and reopens only after a successful same-tag observation',
    { timeout: GROUP_TIMEOUT },
    async () => {
      const tagA = (await bootstrapTag(api, cookie)).tag;
      await withBrowserSession(WEB_ORIGIN, cookie, async ({ context }) => {
        await context.addInitScript(() => {
          const Native = (window as any).EventSource;
          const streams: any[] = [];
          (window as any).__webE1Streams = streams;
          (window as any).EventSource = class extends Native {
            constructor(url: string, init?: unknown) {
              super(url, init);
              streams.push(this);
            }
          };
        });
        const page = await context.newPage();
        let sequence = 0;
        const updates: Array<{
          url: string;
          status: number | null;
          contentType: string;
          requestSeq: number;
        }> = [];
        const observations: Array<{ status: number; tag: string | null; seq: number }> = [];
        page.on('request', (request) => {
          if (/\/api\/web\/v1\/stories\/[^/]+\/updates/.test(request.url())) {
            updates.push({
              url: request.url(),
              status: null,
              contentType: '',
              requestSeq: (sequence += 1),
            });
          }
        });
        page.on('response', (response) => {
          const { pathname } = new URL(response.url());
          if (/\/api\/web\/v1\/stories\/[^/]+\/updates$/.test(pathname)) {
            const entry = updates.find(
              (u) => u.url === response.url() && u.status === null,
            );
            if (entry) {
              entry.status = response.status();
              entry.contentType = response.headers()['content-type'] ?? '';
            }
          }
          if (pathname === '/api/web/v1/me') {
            observations.push({
              status: response.status(),
              tag: response.headers()['x-offscreen-owner'] ?? null,
              seq: (sequence += 1),
            });
          }
        });
        const streamState = () =>
          page.evaluate(() =>
            ((window as any).__webE1Streams as any[]).map((s) => ({
              url: String(s.url),
              state: Number(s.readyState),
            })),
          );
        const storyId = await startScriptedStory(ctx, page, `web-e1-F3-${randomUUID()}`);

        // Quiesce the initial renewal/open sequence: one open stream, stable for 2s.
        let stable = 0;
        await waitUntil(
          async () => {
            const state = await streamState();
            const open = state.length > 0 && state[state.length - 1]?.state === 1;
            const count = state.length;
            await delay(500);
            const again = await streamState();
            stable = open && again.length === count ? stable + 1 : 0;
            return stable >= 4;
          },
          BROWSER_WAIT,
          'a stable open EventSource',
        );
        const baseline = await streamState();
        const updatesBefore = updates.length;
        assert.ok(
          baseline[baseline.length - 1]?.url.includes(`/stories/${storyId}/updates`),
          'stream targets the story updates route',
        );

        // Hold the next actual observation so suspension and reactivation are separable.
        let armed = false;
        let entered = false;
        const release = deferred();
        await page.route('**/api/web/v1/me', async (route) => {
          if (!armed) {
            await route.continue();
            return;
          }
          armed = false;
          entered = true;
          await release.promise;
          await route.continue().catch(() => undefined);
        });
        try {
          armed = true;
          await page.evaluate(() => window.dispatchEvent(new Event('focus')));
          await waitUntil(
            () => entered,
            BROWSER_WAIT,
            'the wake to start an observation request',
          );
          const held = await streamState();
          assert.equal(held.length, baseline.length, 'no new stream while observation is held');
          assert.ok(
            held.every((s) => s.state === 2),
            'the old stream is closed on suspension',
          );
          assert.equal(updates.length, updatesBefore, 'no new updates request before observation');
        } finally {
          release.resolve(); // latch always released
        }
        await waitUntil(
          async () => (await streamState()).length === baseline.length + 1,
          BROWSER_WAIT,
          'a new EventSource after the observation',
        );
        const after = await streamState();
        const reopened = after[after.length - 1];
        assert.equal(reopened?.state === 1 || reopened?.state === 0, true);
        assert.ok(
          reopened?.url.includes(`ownerTag=${encodeURIComponent(tagA)}`),
          'reactivated stream carries the same owner tag',
        );
        assert.ok(
          after.slice(0, -1).every((s) => s.state === 2),
          'old streams stay closed',
        );
        await waitUntil(
          () => updates.length === updatesBefore + 1 && updates[updates.length - 1]?.status !== null,
          BROWSER_WAIT,
          'the reopened stream response',
        );
        const reopenedRequest = updates[updates.length - 1];
        assert.equal(reopenedRequest?.status, 200);
        assert.match(reopenedRequest?.contentType ?? '', /text\/event-stream/);
        const successful = observations.find((o) => o.status === 200 && o.tag === tagA);
        assert.ok(successful, 'successful same-tag observation preceded the reopen');
        assert.ok(
          (successful?.seq ?? Infinity) < (reopenedRequest?.requestSeq ?? 0),
          'new stream was requested only after the successful observation',
        );
      });
    },
  );
}

test(
  'web-e1 C-E: lab browser, races, SSE and diagnostics',
  { timeout: GROUP_TIMEOUT * 4 },
  async (t) => {
    await withAppIntegration(
      async (ctx) => {
        await t.test('C browser races', (child) => groupC(ctx, child));
        await t.test('D deterministic holds', (child) => groupD(ctx, child));
        await t.test('E SSE and diagnostics', (child) => groupE(ctx, child));
        await t.test('F focused G03 browser specimens', (child) => groupF(ctx, child));
      },
      { webE1: true },
    );
  },
);

// ---------------------------------------------------------------- Q1: old API frozen source

type OldHost = (
  run: (ctx: {
    origin: string;
    apiOrigin: string;
    cookie: string;
    user: { id: string; name: string; email: string };
  }) => Promise<void>,
) => Promise<void>;

async function loadOldHost(): Promise<OldHost> {
  const root = process.env['OFFSCREEN_WEB_E1_OLD_ROOT'];
  assert.ok(root, 'OFFSCREEN_WEB_E1_OLD_ROOT must name the frozen old checkout');
  const helper = path.join(
    root as string,
    'tools/api-integration/dist/test/helpers/api-only-auth.js',
  );
  const module = (await import(pathToFileURL(helper).href)) as {
    withApiOnlyAuth: OldHost;
  };
  return module.withApiOnlyAuth;
}

test(
  'web-e1 Q1-old: frozen pre-E1 API stays unmarked and the new web refuses it',
  { timeout: GROUP_TIMEOUT },
  async () => {
    const oldHost = await loadOldHost();
    await oldHost(async (old) => {
      const legacy = await fetch(`${old.origin}/api/me`, {
        headers: { cookie: old.cookie },
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      });
      assert.equal(legacy.status, 200);
      assert.ok(
        legacy.headers.get('x-offscreen-web-protocol') === null,
        'old legacy response is unmarked',
      );
      const guarded = await fetch(`${old.origin}/api/web/v1/me`, {
        headers: {
          cookie: old.cookie,
          'x-offscreen-web-protocol': '1',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT),
      });
      assert.equal(guarded.status, 404);
      assert.ok(
        guarded.headers.get('x-offscreen-web-protocol') === null,
        'old host refuses v1 without a marker',
      );

      // Loopback relay 3001 -> 3199 (no HTTP rewrite, no auth injection).
      const sockets = new Set<net.Socket>();
      let upstreamText = '';
      const relay = net.createServer((client) => {
        sockets.add(client);
        const upstream = net.connect(3199, '127.0.0.1');
        sockets.add(upstream);
        client.on('data', (chunk) => {
          upstreamText += chunk.toString('latin1');
        });
        client.pipe(upstream);
        upstream.pipe(client);
        const drop = () => {
          client.destroy();
          upstream.destroy();
        };
        client.on('error', drop);
        upstream.on('error', drop);
        client.on('close', () => upstream.destroy());
        upstream.on('close', () => client.destroy());
      });
      let web: ChildProcess | undefined;
      try {
        relay.listen(3001, '127.0.0.1');
        await once(relay, 'listening');
        web = spawnNext(3100);
        await waitNextReady(web);
        const storiesResponse = await fetch(`${WEB_ORIGIN}/stories`, {
          headers: { cookie: old.cookie },
          redirect: 'manual',
          signal: AbortSignal.timeout(FETCH_TIMEOUT),
        });
        const html = await storiesResponse.text();
        assert.ok(
          !html.includes(old.user.email) && !html.includes(old.user.name),
          'no private HTML for the old API owner',
        );
        const me = await fetch(`${WEB_ORIGIN}/api/web/v1/me`, {
          headers: {
            cookie: old.cookie,
            'x-offscreen-web-protocol': '1',
          },
          signal: AbortSignal.timeout(FETCH_TIMEOUT),
        });
        assert.ok(me.status !== 200, 'guarded bootstrap unavailable');
        assert.ok(
          me.headers.get('x-offscreen-web-protocol') === null,
          'old API response remains unmarked',
        );
        assert.ok(
          !/GET \/api\/me[ ?]/.test(upstreamText),
          'no fallback GET to legacy /api/me',
        );
        // Browser path too (actual old native cookie).
        await withBrowserSession(WEB_ORIGIN, old.cookie, async ({ context }) => {
          const page = await context.newPage();
          await page.goto(`${WEB_ORIGIN}/stories`).catch(() => null);
          const content = await page.content();
          assert.ok(
            !content.includes(old.user.email),
            'browser shows no private old-owner content',
          );
        });
        assert.ok(
          !/GET \/api\/me[ ?]/.test(upstreamText),
          'browser path made no fallback GET to legacy /api/me',
        );
        // Positive control: the same cookie works on the old API directly.
        const control = await fetch(`${old.origin}/api/me`, {
          headers: { cookie: old.cookie },
          signal: AbortSignal.timeout(FETCH_TIMEOUT),
        });
        assert.equal(control.status, 200);
      } finally {
        if (web) {
          web.kill();
          if (web.exitCode === null) await once(web, 'exit');
        }
        for (const socket of sockets) socket.destroy();
        await new Promise<void>((resolve) => relay.close(() => resolve()));
      }
    });
  },
);
