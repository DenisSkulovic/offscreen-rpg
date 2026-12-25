// GitHub's side of a sign-in, answered in this process; no request leaves the machine.
import { randomBytes } from 'node:crypto';

/** Text that GitHub or the store produces in a failure; it must never come out. */
export const SENTINEL = 'sentinel-c4e1-do-not-print';

export type Failure = 'stall' | 'token-error' | 'user-invalid' | 'user-500';
export interface Identity {
  readonly id: number;
  readonly email: string;
  readonly fail?: Failure;
  /** Told once a request that will never be answered has arrived, with its signal. */
  readonly onStalled?: (signal: AbortSignal | null | undefined) => void;
}
const identities = new Map<string, Identity>(); // authorization code -> identity

/** The authorization code GitHub hands out once this person has agreed. */
export function authorizationCode(identity: Identity): string {
  const code = randomBytes(6).toString('hex');
  identities.set(code, identity);
  return code;
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

export function answerAsGitHub(
  url: URL,
  init: RequestInit | undefined,
): Promise<Response> {
  const tokenCall = url.pathname === '/login/oauth/access_token';
  const code = tokenCall
    ? (new URLSearchParams(
        init?.body instanceof URLSearchParams || typeof init?.body === 'string'
          ? init.body
          : '',
      ).get('code') ?? '')
    : String(new Headers(init?.headers).get('authorization')).replace(
        /^Bearer token-/,
        '',
      );
  const identity = identities.get(code);
  if (!identity) {
    return Promise.resolve(new Response(null, { status: 401 }));
  }
  if (tokenCall) {
    if (identity.fail === 'stall') {
      // Never answers; only the provider's own deadline can settle it.
      return new Promise((_, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const reason: unknown = init.signal?.reason;
          reject(reason instanceof Error ? reason : new Error(String(reason)));
        });
        identity.onStalled?.(init?.signal);
      });
    }
    return Promise.resolve(
      identity.fail === 'token-error'
        ? json({ error: 'bad_verification_code', error_description: SENTINEL })
        : json({ access_token: `token-${code}`, token_type: 'bearer' }),
    );
  }
  if (identity.fail === 'user-invalid') {
    return Promise.resolve(
      new Response(`{"id": ${SENTINEL}`, {
        headers: { 'content-type': 'application/json' },
      }),
    );
  }
  if (identity.fail === 'user-500') {
    return Promise.resolve(json({ message: SENTINEL }, 500));
  }
  return Promise.resolve(
    url.pathname === '/user'
      ? json({
          id: identity.id,
          login: `u${String(identity.id)}`,
          name: `User ${String(identity.id)}`,
          email: identity.email,
          avatar_url: null,
        })
      : json([{ email: identity.email, primary: true, verified: true }]),
  );
}
