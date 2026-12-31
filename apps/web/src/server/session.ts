import 'server-only';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import {
  accountClosureSchema,
  currentUserSchema,
  type AccountClosure,
  type CurrentUser,
} from '@offscreen/authn/schemas';
import { returnDestination } from '@offscreen/authn-web';
import { resolveApiInternalUrl } from '../config/api-internal-url';
import { REQUESTED_PATH_HEADER } from './requested-path';

export class SessionBackendError extends Error {
  constructor() {
    super('Identity service unavailable');
    this.name = 'SessionBackendError';
  }
}

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * The one way Web's server asks the API about a session, outside the transport, which needs the
 * owner tag that these reads give out. `null` when the answer has one of the `absent` statuses;
 * every other outcome (binding, network, timeout, redirect, status, malformed body) is a backend
 * error, never a logout and never a private render.
 */
async function readSession<T>(
  path: string,
  cookieHeader: string,
  schema: {
    safeParse: (
      value: unknown,
    ) => { success: true; data: T } | { success: false };
  },
  absent: readonly number[],
): Promise<T | null> {
  const origin = resolveApiInternalUrl(
    process.env.API_INTERNAL_URL,
    process.env.NODE_ENV,
  );
  if (!origin) {
    throw new SessionBackendError();
  }

  let body: unknown;
  try {
    // eslint-disable-next-line no-restricted-globals -- the read that learns the owner tag cannot send it, and the transport requires one
    const response = await fetch(`${origin}${path}`, {
      method: 'GET',
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (absent.includes(response.status)) {
      return null;
    }
    if (response.status !== 200) {
      throw new SessionBackendError();
    }
    body = await response.json();
  } catch {
    throw new SessionBackendError();
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new SessionBackendError();
  }
  return parsed.data;
}

/** The signed-in user for this cookie, or null when the API answers 401. */
export function fetchSessionUser(
  cookieHeader: string,
): Promise<CurrentUser | null> {
  return readSession('/api/me', cookieHeader, currentUserSchema, [401]);
}

/** The closure of this cookie's account: 404 is an open account, 401 nobody. */
function fetchClosure(cookieHeader: string): Promise<AccountClosure | null> {
  return readSession(
    '/api/account/closure',
    cookieHeader,
    accountClosureSchema,
    [401, 404],
  );
}

/** Request-scoped memoization; each private page still invokes this entry independently. */
export const requireUser = cache(async (): Promise<CurrentUser> => {
  const request = await headers();
  const user = await fetchSessionUser(request.get('cookie') ?? '');
  if (!user) {
    // WEB-57: signing in returns to the page that was asked for.
    const returnTo = returnDestination(request.get(REQUESTED_PATH_HEADER));
    redirect(
      returnTo === undefined
        ? '/sign-in'
        : `/sign-in?${new URLSearchParams({ returnTo }).toString()}`,
    );
  }
  return user;
});

/**
 * The signed-in user on a public page, or null when signed out or when the session cannot be
 * resolved: a public page never fails because identity is unavailable (WEB-58, WEB-59).
 */
export async function findUser(): Promise<CurrentUser | null> {
  try {
    return await fetchSessionUser((await headers()).get('cookie') ?? '');
  } catch (error) {
    if (error instanceof SessionBackendError) {
      return null;
    }
    throw error;
  }
}

/**
 * The closed account of the restore page, and whether its time to restore has passed; anybody
 * else goes to sign in (WEB-84).
 */
export async function requireClosure(): Promise<{
  closure: AccountClosure;
  over: boolean;
}> {
  const closure = await fetchClosure((await headers()).get('cookie') ?? '');
  if (!closure) {
    redirect('/sign-in');
  }
  return { closure, over: Date.parse(closure.restorableUntil) <= Date.now() };
}

/** The closed account on the sign-in page, or null: like `findUser`, it never fails the page. */
export async function findClosure(): Promise<AccountClosure | null> {
  try {
    return await fetchClosure((await headers()).get('cookie') ?? '');
  } catch (error) {
    if (error instanceof SessionBackendError) {
      return null;
    }
    throw error;
  }
}
