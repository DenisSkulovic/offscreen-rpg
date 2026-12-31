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

export const closure = {
  name: 'N',
  email: 'n@example.com',
  ownerTag,
  accountTag,
  closedAt: '2026-12-01T10:00:00.000Z',
  restorableUntil: '2999-01-01T00:00:00.000Z',
};
export const closed = () =>
  new Response(JSON.stringify(closure), { status: 200 });
export const notClosed = () => new Response(null, { status: 404 });

/** `GET /api/me` answers as for no session, and the closure read by `answer`. */
export function closureRead(answer: () => Response) {
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  const read = vi.fn((url: string, _init?: RequestInit) =>
    Promise.resolve(
      url.endsWith('/api/account/closure') ? answer() : signedOut(),
    ),
  );
  vi.stubGlobal('fetch', read);
  return read;
}

/** Every session read is answered by `answer`. */
export function session(answer: () => Response) {
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(answer())),
  );
}
