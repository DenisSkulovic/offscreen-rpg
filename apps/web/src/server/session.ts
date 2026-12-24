import 'server-only';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { currentUserSchema, type CurrentUser } from '@offscreen/authn/schemas';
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
 * The signed-in user for this cookie, or null when the API answers 401. Every other
 * outcome (binding, network, timeout, redirect, status, malformed body) is a backend error,
 * never a logout and never a private render.
 */
export async function fetchSessionUser(
  cookieHeader: string,
): Promise<CurrentUser | null> {
  const origin = resolveApiInternalUrl(
    process.env.API_INTERNAL_URL,
    process.env.NODE_ENV,
  );
  if (!origin) {
    throw new SessionBackendError();
  }

  let user: unknown;
  try {
    // eslint-disable-next-line no-restricted-globals -- the read that learns the owner tag cannot send it, and the transport requires one
    const response = await fetch(`${origin}/api/me`, {
      method: 'GET',
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (response.status === 401) {
      return null;
    }
    if (response.status !== 200) {
      throw new SessionBackendError();
    }
    user = await response.json();
  } catch {
    throw new SessionBackendError();
  }
  const parsed = currentUserSchema.safeParse(user);
  if (!parsed.success) {
    throw new SessionBackendError();
  }
  return parsed.data;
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
