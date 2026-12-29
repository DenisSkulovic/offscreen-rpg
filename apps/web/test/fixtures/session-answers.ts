import { vi } from 'vitest';

export const ownerTag = `v1.player.${'a'.repeat(64)}`;

export const accountTag = `v1.account.${'b'.repeat(64)}`;

export const signedIn = () =>
  new Response(
    JSON.stringify({
      id: 'u1',
      name: 'N',
      email: 'n@example.com',
      ownerTag,
      accountTag,
    }),
    { status: 200 },
  );
export const signedOut = () => new Response(null, { status: 401 });
export const outage = () => new Response(null, { status: 503 });

/** Every session read is answered by `answer`. */
export function session(answer: () => Response) {
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(answer())),
  );
}
