import 'server-only';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { z } from 'zod';
import { resolveRuntimeBinding } from './web-profile';

const userSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
});

export type SessionUser = z.infer<typeof userSchema>;

export class SessionBackendError extends Error {
  constructor() {
    super('Identity service unavailable');
    this.name = 'SessionBackendError';
  }
}

const REQUEST_TIMEOUT_MS = 10_000;

export async function fetchSessionUser(cookieHeader: string): Promise<SessionUser> {
  const binding = resolveRuntimeBinding(
    process.env.OFFSCREEN_WEB_ARTIFACT_PROFILE,
    process.env,
  );
  if (!binding.ok) throw new SessionBackendError();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${binding.origin}/api/me`, {
      method: 'GET',
      headers: cookieHeader ? { cookie: cookieHeader } : {},
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
    if (response.status === 401) redirect('/sign-in');
    if (response.status !== 200) throw new SessionBackendError();
    const parsed = userSchema.safeParse(await response.json());
    if (!parsed.success) throw new SessionBackendError();
    return parsed.data;
  } catch (error) {
    if (
      error &&
      typeof error === 'object' &&
      'digest' in error &&
      typeof (error as { digest?: string }).digest === 'string' &&
      (error as { digest: string }).digest.startsWith('NEXT_REDIRECT')
    ) {
      throw error;
    }
    throw new SessionBackendError();
  } finally {
    clearTimeout(timer);
  }
}

/** Request-scoped memoization; each private page still invokes this entry independently. */
export const requireUser = cache(async (): Promise<SessionUser> => {
  const cookie = (await headers()).get('cookie') ?? '';
  return fetchSessionUser(cookie);
});