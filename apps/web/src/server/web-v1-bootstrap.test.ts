import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NestProtocolError, NestTransientError } from './nest-errors';

const LAB_NEST = 'http://game-api.lab-edge.svc.cluster.local:3001';
const TAG_A = `v1.player.${'a'.repeat(64)}`;
const TAG_B = `v1.player.${'b'.repeat(64)}`;
const STAFF_TAG = `v1.staff.${'c'.repeat(64)}`;

let requestHeaders: Headers;

vi.mock('next/headers', () => ({
  headers: vi.fn(async () => requestHeaders),
}));
vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('@offscreen/admin-interface/admin', async () => {
  const { z } = await import('zod');
  return { adminSelfV1Schema: z.object({ actorId: z.string() }) };
});
vi.mock('@/src/features/session/sign-in-button', () => ({
  SignInButton: () => null,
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
  requestHeaders = new Headers({ cookie: 'session=one' });
});

afterEach(() => {
  vi.unstubAllGlobals();
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

function v1(status: number, body: unknown, headers: Record<string, string> = {}, marked = true) {
  return new Response(JSON.stringify(body), {
    status,
    headers: marked ? { 'x-offscreen-web-protocol': '1', ...headers } : headers,
  });
}
function stub(response: () => Response) {
  const mock = vi.fn(async () => response());
  vi.stubGlobal('fetch', mock);
  return mock;
}

const player = { id: 'p1', name: 'Synthetic', email: 'p@example.invalid' };

describe('requireViewer', () => {
  it('builds the viewer context from a marked, tagged 2xx and forwards the request cookie', async () => {
    const fetchMock = stub(() => v1(200, player, { 'x-offscreen-owner': TAG_A }));
    const { requireViewer } = await import('./viewer');
    const viewer = await requireViewer();
    expect(viewer).toEqual({ user: player, cookie: 'session=one', purpose: 'player', ownerTag: TAG_A });
    expect((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toEqual({
      cookie: 'session=one',
    });
  });

  it('two requests with different cookies yield independent contexts', async () => {
    let n = 0;
    stub(() => v1(200, player, { 'x-offscreen-owner': n++ === 0 ? TAG_A : TAG_B }));
    const { requireViewer } = await import('./viewer');
    const first = await requireViewer();
    requestHeaders = new Headers({ cookie: 'session=two' });
    const second = await requireViewer();
    expect(first).toMatchObject({ cookie: 'session=one', ownerTag: TAG_A });
    expect(second).toMatchObject({ cookie: 'session=two', ownerTag: TAG_B });
  });

  it('marked 401 redirects to sign-in via Next control flow, not an unavailable error', async () => {
    stub(() => v1(401, {}));
    requestHeaders = new Headers({ cookie: 'session=one', 'x-pathname': '/stories' });
    const { requireViewer } = await import('./viewer');
    const error = await requireViewer().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/^NEXT_REDIRECT:\/sign-in/);
    expect(error).not.toBeInstanceOf(NestTransientError);
  });

  it('marked 503 is transient, not a redirect', async () => {
    stub(() => v1(503, {}));
    const { requireViewer } = await import('./viewer');
    const { redirect } = await import('next/navigation');
    vi.mocked(redirect).mockClear();
    await expect(requireViewer()).rejects.toBeInstanceOf(NestTransientError);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('unmarked 200 with a plausible user and tag cannot create an owner (negative)', async () => {
    stub(() => v1(200, player, { 'x-offscreen-owner': TAG_A }, false));
    const { requireViewer } = await import('./viewer');
    await expect(requireViewer()).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('unmarked 401 is not treated as sign-in redirect (negative)', async () => {
    stub(() => v1(401, {}, {}, false));
    const { requireViewer } = await import('./viewer');
    const { redirect } = await import('next/navigation');
    vi.mocked(redirect).mockClear();
    await expect(requireViewer()).rejects.toBeInstanceOf(NestProtocolError);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('marked 2xx missing the owner tag throws before any user is created (negative)', async () => {
    stub(() => v1(200, player));
    const { requireViewer } = await import('./viewer');
    await expect(requireViewer()).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('a staff-purpose tag on the player bootstrap is rejected (negative)', async () => {
    stub(() => v1(200, player, { 'x-offscreen-owner': STAFF_TAG }));
    const { requireViewer } = await import('./viewer');
    await expect(requireViewer()).rejects.toBeInstanceOf(NestProtocolError);
  });
});

// admin-actor imports the built @offscreen/admin-interface package (dist is not committed).
// Vite cannot resolve it unbuilt, even when mocked, so run these only when the build exists.
const adminInterfaceBuilt = existsSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    '../../../../packages/domain/admin-interface/dist/src/admin.js',
  ),
);

describe.skipIf(!adminInterfaceBuilt)('requireAdminActor', () => {
  const self = { actorId: 'a1' };

  it('marked 401 redirects to the control sign-in; 403 to /control/enter', async () => {
    const { requireAdminActor } = await import('./admin-actor');
    stub(() => v1(401, {}));
    const e401 = await requireAdminActor().catch((e: unknown) => e);
    expect((e401 as Error).message).toMatch(/^NEXT_REDIRECT:\/sign-in/);
    stub(() => v1(403, {}));
    const e403 = await requireAdminActor().catch((e: unknown) => e);
    expect((e403 as Error).message).toBe('NEXT_REDIRECT:/control/enter');
  });

  it('unmarked 403 never redirects to enter (legacy is not a denial) (negative)', async () => {
    stub(() => v1(403, {}, {}, false));
    const { requireAdminActor } = await import('./admin-actor');
    const { redirect } = await import('next/navigation');
    vi.mocked(redirect).mockClear();
    await expect(requireAdminActor()).rejects.toBeInstanceOf(NestProtocolError);
    expect(redirect).not.toHaveBeenCalled();
  });

  it('marked 503 is transient; unmarked 200 and tagless 200 cannot create an actor (negative)', async () => {
    const { requireAdminActor } = await import('./admin-actor');
    stub(() => v1(503, {}));
    await expect(requireAdminActor()).rejects.toBeInstanceOf(NestTransientError);
    stub(() => v1(200, self, { 'x-offscreen-owner': STAFF_TAG }, false));
    await expect(requireAdminActor()).rejects.toBeInstanceOf(NestProtocolError);
    stub(() => v1(200, self));
    await expect(requireAdminActor()).rejects.toBeInstanceOf(NestProtocolError);
  });

  it('uses the staff bootstrap endpoint and rejects a player tag (negative)', async () => {
    const fetchMock = stub(() => v1(200, self, { 'x-offscreen-owner': TAG_A }));
    const { requireAdminActor } = await import('./admin-actor');
    await expect(requireAdminActor()).rejects.toBeInstanceOf(NestProtocolError);
    expect((fetchMock.mock.calls[0] as unknown as [string])[0]).toBe(
      `${LAB_NEST}/api/web/v1/admin/me`,
    );
  });
});

describe('sign-in page', () => {
  const props = { searchParams: Promise.resolve({}) };

  it('signed-in redirect is not swallowed by the bootstrap catch', async () => {
    stub(() => v1(200, player, { 'x-offscreen-owner': TAG_A }));
    const { default: SignIn } = await import('../../app/sign-in/page');
    const error = await SignIn(props).catch((e: unknown) => e);
    expect((error as Error).message).toBe('NEXT_REDIRECT:/stories');
  });

  it.each([
    ['transport failure', () => { throw new Error('down'); }],
    ['unmarked success', () => v1(200, player, { 'x-offscreen-owner': TAG_A }, false)],
  ])('%s still renders sign-in and does not redirect (negative)', async (_n, impl) => {
    vi.stubGlobal('fetch', vi.fn(async () => (impl as () => Response)()));
    const { default: SignIn } = await import('../../app/sign-in/page');
    const { redirect } = await import('next/navigation');
    vi.mocked(redirect).mockClear();
    const element = await SignIn(props);
    expect(element).toBeTruthy();
    expect(redirect).not.toHaveBeenCalled();
  });

  it('marked 401 renders sign-in', async () => {
    stub(() => v1(401, {}));
    const { default: SignIn } = await import('../../app/sign-in/page');
    await expect(SignIn(props)).resolves.toBeTruthy();
  });
});
