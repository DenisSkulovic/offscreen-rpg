import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  NestAbortedError,
  NestOwnerChangedError,
  NestProtocolError,
  NestTransientError,
} from './nest-errors';

const LAB_NEST = 'http://game-api.lab-edge.svc.cluster.local:3001';
const TAG_A = `v1.player.${'a'.repeat(64)}`;
const TAG_B = `v1.player.${'b'.repeat(64)}`;
const STAFF_TAG = `v1.staff.${'c'.repeat(64)}`;

vi.mock('next/navigation', () => ({
  redirect: vi.fn(() => {
    throw new Error('NEXT_REDIRECT');
  }),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));

const ENV_KEYS = [
  'OFFSCREEN_WEB_ARTIFACT_PROFILE',
  'OFFSCREEN_WEB_PROFILE',
  'OFFSCREEN_WEB_API_NAMESPACE',
] as const;
const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));

beforeEach(() => {
  process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE = 'release-edge';
  process.env.OFFSCREEN_WEB_PROFILE = 'release-edge';
  process.env.OFFSCREEN_WEB_API_NAMESPACE = 'lab-edge';
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const ctx = (cookie = 'session=1', ownerTag = TAG_A) => ({
  cookie,
  purpose: 'player' as const,
  ownerTag,
});

function v1(
  status: number,
  body: string | null,
  headers: Record<string, string> = {},
  marked = true,
): Response {
  return new Response(body, {
    status,
    headers: marked ? { 'x-offscreen-web-protocol': '1', ...headers } : headers,
  });
}
const ok = (tag = TAG_A, body = '{"id":"a"}') =>
  v1(200, body, { 'x-offscreen-owner': tag });

function stubFetch(impl: (url: string, init: RequestInit) => Promise<Response> | Response) {
  const mock = vi.fn(async (url: string, init: RequestInit) => impl(url, init));
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Body stream that never completes but errors when the request signal aborts. */
function hangingBody(init: RequestInit, headers: Record<string, string>): Response {
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      init.signal?.addEventListener('abort', () => controller.error(new Error('aborted')));
    },
  });
  return new Response(stream, { status: 200, headers });
}

describe('origin gating', () => {
  it('refuses SSR with a typed transient failure when the profile is unbound or foreign; no fetch', async () => {
    const fetchMock = stubFetch(() => ok());
    const { nestFetch } = await import('./nest-reader');
    for (const mutate of [
      () => delete process.env.OFFSCREEN_WEB_API_NAMESPACE,
      () => {
        process.env.OFFSCREEN_WEB_API_NAMESPACE = 'offscreen-dev-1';
      },
      () => {
        process.env.OFFSCREEN_WEB_PROFILE = 'local-compat';
      },
    ]) {
      mutate();
      const error = await nestFetch(ctx(), '/api/stories').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NestTransientError);
      expect(error).toMatchObject({ status: 0, kind: 'transient' });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('nestFetch request shape', () => {
  it('reads canonical path via /api/web/v1 with cookie, owner, no-store, manual redirect', async () => {
    const fetchMock = stubFetch(() => ok());
    const { nestFetch } = await import('./nest-reader');
    await nestFetch(ctx('session=abc'), '/api/stories?limit=2');
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${LAB_NEST}/api/web/v1/stories?limit=2`);
    expect(init).toMatchObject({
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      headers: { cookie: 'session=abc', 'x-offscreen-owner': TAG_A },
    });
  });

  it('two requests keep independent cookies and owner tags', async () => {
    const fetchMock = stubFetch((_url, init) => {
      const headers = init.headers as Record<string, string>;
      return ok(headers['x-offscreen-owner']);
    });
    const { nestFetch } = await import('./nest-reader');
    await Promise.all([
      nestFetch(ctx('session=one', TAG_A), '/api/stories'),
      nestFetch(ctx('session=two', TAG_B), '/api/drafts'),
    ]);
    const seen = fetchMock.mock.calls.map(([, init]) => init.headers);
    expect(seen).toContainEqual({ cookie: 'session=one', 'x-offscreen-owner': TAG_A });
    expect(seen).toContainEqual({ cookie: 'session=two', 'x-offscreen-owner': TAG_B });
  });

  it('rejects non-admitted, v1-prefixed, traversal and cross-purpose paths without fetching (negative)', async () => {
    const fetchMock = stubFetch(() => ok());
    const { nestFetch } = await import('./nest-reader');
    for (const path of [
      '/api/auth/session',
      '/api/web/v1/stories',
      '/api/stories/../admin/players',
      '/api/stories/%2e%2e',
      '/api/admin/players',
      'stories',
    ]) {
      await expect(nestFetch(ctx(), path)).rejects.toBeInstanceOf(NestProtocolError);
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects an invalid ctx owner tag (wrong purpose, malformed) before fetching', async () => {
    const fetchMock = stubFetch(() => ok());
    const { nestFetch } = await import('./nest-reader');
    for (const tag of [STAFF_TAG, 'v1.player.short', '']) {
      await expect(nestFetch(ctx('s=1', tag), '/api/stories')).rejects.toBeInstanceOf(
        NestProtocolError,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('protocol marker and owner validation', () => {
  it('accepts a marked 2xx with the matching owner and returns a readable buffered Response', async () => {
    stubFetch(() => ok(TAG_A, '{"id":"x"}'));
    const { nestFetch } = await import('./nest-reader');
    const response = await nestFetch(ctx(), '/api/stories');
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ id: 'x' });
  });

  it.each([
    ['missing', undefined],
    ['malformed', 'v1.player.xyz'],
    ['wrong purpose', STAFF_TAG],
    ['uppercase hex', `v1.player.${'A'.repeat(64)}`],
    ['duplicated', `${TAG_A}, ${TAG_A}`],
  ])('marked 2xx with %s owner header is a protocol failure (negative)', async (_n, tag) => {
    stubFetch(() => v1(200, '{}', tag === undefined ? {} : { 'x-offscreen-owner': tag }));
    const { nestFetch } = await import('./nest-reader');
    await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('valid tag that differs from the request owner is owner-changed, never adopted (negative)', async () => {
    stubFetch(() => ok(TAG_B));
    const { nestFetch } = await import('./nest-reader');
    await expect(nestFetch(ctx('s=1', TAG_A), '/api/stories')).rejects.toBeInstanceOf(
      NestOwnerChangedError,
    );
  });

  it.each([200, 401, 403, 404, 503])(
    'unmarked %i is a protocol failure, not data or denial (negative)',
    async (status) => {
      stubFetch(() => v1(status, '{}', { 'x-offscreen-owner': TAG_A }, false));
      const { nestFetch } = await import('./nest-reader');
      await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
    },
  );

  it('marker value other than "1" is invalid (negative)', async () => {
    stubFetch(() => v1(200, '{}', { 'x-offscreen-protocol': '1', 'x-offscreen-web-protocol': '2', 'x-offscreen-owner': TAG_A }));
    const { nestFetch } = await import('./nest-reader');
    await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('marked 409 web_owner_changed (flat or nested) maps to owner-changed with no replacement tag', async () => {
    const { nestFetch } = await import('./nest-reader');
    for (const body of [
      '{"code":"web_owner_changed"}',
      '{"message":{"code":"web_owner_changed"}}',
    ]) {
      stubFetch(() => v1(409, body, { 'x-offscreen-owner': TAG_B }));
      const error = await nestFetch(ctx(), '/api/stories').catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NestOwnerChangedError);
      expect(JSON.stringify(error)).not.toContain(TAG_B);
    }
  });

  it('marked 400/428 are protocol failures', async () => {
    const { nestFetch } = await import('./nest-reader');
    for (const status of [400, 428]) {
      stubFetch(() => v1(status, '{}'));
      await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
    }
  });

  it('marked non-success statuses need no owner and are returned for classification', async () => {
    const { nestFetch } = await import('./nest-reader');
    for (const status of [401, 403, 404, 503]) {
      stubFetch(() => v1(status, '{}'));
      const response = await nestFetch(ctx(), '/api/stories');
      expect(response.status).toBe(status);
    }
  });
});

describe('redirect, deadline and abort', () => {
  it('a 3xx or opaque redirect fails closed and is never followed (negative)', async () => {
    const fetchMock = stubFetch(() =>
      v1(302, null, { location: 'http://elsewhere.invalid/' }),
    );
    const { nestFetch } = await import('./nest-reader');
    await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('oversized body fails closed', async () => {
    stubFetch(() => ok(TAG_A, 'x'.repeat(4 * 1024 * 1024 + 1)));
    const { nestFetch } = await import('./nest-reader');
    await expect(nestFetch(ctx(), '/api/stories')).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('a body that never completes hits the deadline as transient, not aborted', async () => {
    stubFetch((_u, init) =>
      hangingBody(init, { 'x-offscreen-web-protocol': '1', 'x-offscreen-owner': TAG_A }),
    );
    const { nestFetch } = await import('./nest-reader');
    const error = await nestFetch(ctx(), '/api/stories', { timeoutMs: 25 }).catch(
      (e: unknown) => e,
    );
    expect(error).toBeInstanceOf(NestTransientError);
    expect(error).not.toBeInstanceOf(NestAbortedError);
  });

  it('caller abort (during headers) is NestAbortedError, not transient', async () => {
    stubFetch(
      (_u, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
        }),
    );
    const { nestFetch } = await import('./nest-reader');
    const controller = new AbortController();
    const pending = nestFetch(ctx(), '/api/stories', {
      timeoutMs: 5000,
      signal: controller.signal,
    }).catch((e: unknown) => e);
    controller.abort();
    expect(await pending).toBeInstanceOf(NestAbortedError);
  });

  it('caller abort during body read is NestAbortedError', async () => {
    stubFetch((_u, init) =>
      hangingBody(init, { 'x-offscreen-web-protocol': '1', 'x-offscreen-owner': TAG_A }),
    );
    const { nestFetch } = await import('./nest-reader');
    const controller = new AbortController();
    const pending = nestFetch(ctx(), '/api/stories', {
      timeoutMs: 5000,
      signal: controller.signal,
    }).catch((e: unknown) => e);
    setTimeout(() => controller.abort(), 10);
    expect(await pending).toBeInstanceOf(NestAbortedError);
  });

  it('deadline elapsing with an un-aborted caller signal stays transient (negative)', async () => {
    stubFetch(
      (_u, init) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('timeout')));
        }),
    );
    const { nestFetch } = await import('./nest-reader');
    const controller = new AbortController();
    const error = await nestFetch(ctx(), '/api/stories', {
      timeoutMs: 20,
      signal: controller.signal,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NestTransientError);
  });

  it('transport failure is transient, never not_found', async () => {
    stubFetch(() => {
      throw new Error('network down');
    });
    const { nestFetch } = await import('./nest-reader');
    const error = await nestFetch(ctx(), '/api/stories').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NestTransientError);
    expect(error).toMatchObject({ status: 0, kind: 'transient' });
  });
});

describe('bootstrapNestIdentity', () => {
  it('player and staff hit only /me and /admin/me with the given cookie', async () => {
    const fetchMock = stubFetch((url) =>
      ok(url.endsWith('/admin/me') ? STAFF_TAG : TAG_A),
    );
    const { bootstrapNestIdentity } = await import('./nest-reader');
    const player = await bootstrapNestIdentity('p=1', 'player');
    const staff = await bootstrapNestIdentity('s=1', 'staff');
    expect(player.ownerTag).toBe(TAG_A);
    expect(staff.ownerTag).toBe(STAFF_TAG);
    expect(fetchMock.mock.calls.map(([u]) => u)).toEqual([
      `${LAB_NEST}/api/web/v1/me`,
      `${LAB_NEST}/api/web/v1/admin/me`,
    ]);
    expect(fetchMock.mock.calls[0]![1].headers).toEqual({ cookie: 'p=1' });
  });

  it('marked non-2xx returns null owner tag; unmarked 401/404 is a protocol failure (negative)', async () => {
    const { bootstrapNestIdentity } = await import('./nest-reader');
    stubFetch(() => v1(401, '{}'));
    const denied = await bootstrapNestIdentity('p=1', 'player');
    expect(denied.response.status).toBe(401);
    expect(denied.ownerTag).toBeNull();
    for (const status of [401, 404]) {
      stubFetch(() => v1(status, '{}', {}, false));
      await expect(bootstrapNestIdentity('p=1', 'player')).rejects.toBeInstanceOf(
        NestProtocolError,
      );
    }
  });

  it('expected tag mismatch is owner-changed and the other tag is not adopted', async () => {
    stubFetch(() => ok(TAG_B));
    const { bootstrapNestIdentity } = await import('./nest-reader');
    await expect(bootstrapNestIdentity('p=1', 'player', TAG_A)).rejects.toBeInstanceOf(
      NestOwnerChangedError,
    );
  });
});

describe('readNestJson and route policy', () => {
  const schema = z.object({ id: z.string() });

  it('parses a marked, owned success', async () => {
    stubFetch(() => ok());
    const { readNestJson } = await import('./nest-reader');
    await expect(readNestJson(ctx(), '/api/stories', schema)).resolves.toEqual({ id: 'a' });
  });

  it('marked concealed 404 -> notFound; optional returns null', async () => {
    stubFetch(() => v1(404, '{}'));
    const { readNestJson } = await import('./nest-reader');
    await expect(readNestJson(ctx(), '/api/stories/abc', schema)).rejects.toThrow(
      'NEXT_NOT_FOUND',
    );
    await expect(
      readNestJson(ctx(), '/api/stories/abc', schema, { optional: true }),
    ).resolves.toBeNull();
  });

  it('unmarked legacy 404 never reaches notFound nor optional null (negative)', async () => {
    stubFetch(() => v1(404, '{}', {}, false));
    const { notFound } = await import('next/navigation');
    vi.mocked(notFound).mockClear();
    const { readNestJson } = await import('./nest-reader');
    for (const optional of [false, true] as const) {
      const error = await readNestJson(ctx(), '/api/stories/abc', schema, {
        optional,
      } as { optional: true }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NestProtocolError);
    }
    expect(notFound).not.toHaveBeenCalled();
  });

  it('marked 401 redirects to sign-in; 403 and 503 are transient, not denial/not-found', async () => {
    const { readNestJson } = await import('./nest-reader');
    const { redirect } = await import('next/navigation');
    stubFetch(() => v1(401, '{}'));
    await expect(readNestJson(ctx(), '/api/stories', schema)).rejects.toThrow('NEXT_REDIRECT');
    expect(redirect).toHaveBeenCalledWith('/sign-in');
    for (const status of [403, 503]) {
      stubFetch(() => v1(status, '{}'));
      const error = await readNestJson(ctx(), '/api/stories', schema).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NestTransientError);
      expect(error).toMatchObject({ status });
    }
  });

  it('2xx body not matching the schema is a protocol failure without payload text', async () => {
    stubFetch(() => ok(TAG_A, '{"id":7,"secret":"LEAK"}'));
    const { readNestJson } = await import('./nest-reader');
    const error = await readNestJson(ctx(), '/api/stories', schema).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(NestProtocolError);
    expect((error as Error).message).not.toContain('LEAK');
  });
});
