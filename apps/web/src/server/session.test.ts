import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionBackendError, fetchSessionUser } from './session';

vi.mock('next/navigation', () => ({
  redirect: (url: string) => {
    const error = new Error('NEXT_REDIRECT');
    (error as Error & { digest: string }).digest = `NEXT_REDIRECT;replace;${url}`;
    throw error;
  },
}));

describe('fetchSessionUser', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('returns a validated user on 200', async () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ id: 'u1', name: 'N', email: 'n@example.com' }),
          { status: 200 },
        ),
      ),
    );
    const user = await fetchSessionUser('session=1');
    expect(user).toEqual({ id: 'u1', name: 'N', email: 'n@example.com' });
    const call = (fetch as ReturnType<typeof vi.fn>).mock.calls[0];
    expect(call?.[1]?.headers).toEqual({ cookie: 'session=1' });
    expect(call?.[1]?.cache).toBe('no-store');
    expect(call?.[1]?.redirect).toBe('error');
  });

  it('redirects on 401', async () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 401 })),
    );
    await expect(fetchSessionUser('session=1')).rejects.toMatchObject({
      digest: expect.stringContaining('NEXT_REDIRECT'),
    });
  });

  it('fails closed on backend errors', async () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 503 })));
    await expect(fetchSessionUser('session=1')).rejects.toBeInstanceOf(
      SessionBackendError,
    );
  });

  it('does not forward arbitrary incoming headers beyond cookie', async () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    const spy = vi.fn(async () =>
      new Response(
        JSON.stringify({ id: 'u2', name: 'B', email: 'b@example.com' }),
        { status: 200 },
      ),
    );
    vi.stubGlobal('fetch', spy);
    await fetchSessionUser('session=second');
    const call = spy.mock.calls[0] as [string, RequestInit] | undefined;
    const init = call?.[1];
    const headers = init?.headers as Record<string, string>;
    expect(Object.keys(headers)).toEqual(['cookie']);
  });

  it('second cookie cannot receive the first user payload', async () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
  let call = 0;
    vi.stubGlobal('fetch', vi.fn(async (_url, init) => {
      call += 1;
      const id = String(init?.headers?.cookie).includes('first') ? 'first' : 'second';
      return new Response(
        JSON.stringify({ id, name: id, email: `${id}@example.com` }),
        { status: 200 },
      );
    }));
    const first = await fetchSessionUser('session=first');
    const second = await fetchSessionUser('session=second');
    expect(first.id).toBe('first');
    expect(second.id).toBe('second');
    expect(call).toBe(2);
  });
});