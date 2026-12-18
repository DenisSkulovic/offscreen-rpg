import { APIError } from 'better-auth/api';
import type { Auth } from './auth.js';
import { deriveOwnerTag } from './owner-tag.js';
import { currentUserSchema, type CurrentUser } from './schemas.js';

export type AuthenticatedUser = Readonly<{ userId: string }>;

export type SessionResolution =
  | { status: 'authenticated'; actor: AuthenticatedUser; user: CurrentUser }
  | { status: 'unauthenticated' }
  | { status: 'unavailable' };

/** What the session read uses of the auth product: one read, answering the fields the projection needs. */
type SessionSource = Readonly<{
  ownerTagKey: Auth['ownerTagKey'];
  api: Readonly<{
    getSession(input: {
      headers: Headers;
      query: { disableCookieCache: boolean; disableRefresh: boolean };
    }): Promise<{
      user: { id: string; name: string; email: string };
      session: { id: string };
    } | null>;
  }>;
}>;

/**
 * One verified, database-backed session read. Missing, expired or revoked sessions are
 * unauthenticated; a native storage failure is unavailable; anything else propagates so the
 * host answers a sanitized 500. No session refresh and no cookie cache.
 */
export async function resolveSession(
  auth: SessionSource,
  headers: Headers,
): Promise<SessionResolution> {
  let session;
  try {
    session = await auth.api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  } catch (error) {
    if (
      error instanceof APIError &&
      error.body?.code === 'FAILED_TO_GET_SESSION'
    ) {
      return { status: 'unavailable' };
    }
    throw error;
  }
  if (!session) {
    return { status: 'unauthenticated' };
  }
  const user = currentUserSchema.parse({
    id: session.user.id,
    name: session.user.name,
    email: session.user.email,
    ownerTag: deriveOwnerTag(
      auth.ownerTagKey,
      session.user.id,
      session.session.id,
    ),
  });
  return { status: 'authenticated', actor: { userId: user.id }, user };
}
