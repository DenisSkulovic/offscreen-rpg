import { vi } from 'vitest';

export const ownerTag = `v1.player.${'a'.repeat(64)}`;
export const accountTag = `v1.account.${'b'.repeat(64)}`;
const user = {
  id: 'u1',
  name: 'N',
  email: 'n@example.com',
  ownerTag,
  accountTag,
};

/**
 * `/api/me` always succeeds; the arguments answer `/api/admin/me`. Returns the paths asked for,
 * in order.
 */
export function adminAnswers(status: number, body: unknown): string[] {
  const requested: string[] = [];
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string) => {
      requested.push(new URL(url).pathname);
      return Promise.resolve(
        url.endsWith('/api/admin/me')
          ? new Response(JSON.stringify(body), { status })
          : new Response(JSON.stringify(user), { status: 200 }),
      );
    }),
  );
  return requested;
}

export const refused = (status: number, code: string) =>
  adminAnswers(status, { type: 'about:blank', title: 'x', status, code });
