import { APIError } from 'better-auth/api';
import { currentUserSchema } from '../schemas/current-user.schema.js';
import { deriveOwnerTag } from './owner-tag.rules.js';
import type { SessionRepository } from './session.repository.js';
import type { SessionResolution, SessionSource } from './session.types.js';

/** Who is asking: the verified, database-backed session and its end. */
export class SessionService {
  constructor(
    /** Read at each use: the instance is built after the service its hooks call. */
    private readonly auth: () => SessionSource,
    private readonly sessions: SessionRepository,
  ) {}

  /**
   * One verified, database-backed session read. Missing, expired or revoked sessions are
   * unauthenticated; a native storage failure is unavailable; anything else propagates so the
   * host answers a sanitized 500. No session refresh and no cookie cache.
   */
  async resolveSession(headers: Headers): Promise<SessionResolution> {
    let session;
    try {
      session = await this.readSession(headers);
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
        this.auth().ownerTagKey,
        session.user.id,
        session.session.id,
      ),
    });
    return { status: 'authenticated', actor: { userId: user.id }, user };
  }

  /**
   * Runs before native sign-out, which itself ignores a failed deletion. A valid current session
   * must be confirmed revoked first; any failure or doubt answers 503 and leaves the cookie, so the
   * browser can retry. An absent or invalid session lets native sign-out clear the stale cookie.
   */
  async revokeCurrentSession(headers: Headers | undefined): Promise<void> {
    if (!headers) {
      throw this.signOutUnavailable();
    }
    try {
      const current = await this.readSession(headers);
      if (!current) {
        return;
      }
      // Native revocation deletes the row and reads it back; the token is the server-resolved one.
      const revoked = await this.auth().api.revokeSession({
        headers,
        body: { token: current.session.token },
      });
      if (revoked.status) {
        return;
      }
    } catch {
      // Lookup, deletion or nested authorization failed: the outcome is not confirmed.
    }
    throw this.signOutUnavailable();
  }

  async removeExpiredSessions(): Promise<void> {
    await this.sessions.deleteExpired();
  }

  private readSession(headers: Headers) {
    return this.auth().api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }

  private signOutUnavailable() {
    return new APIError('SERVICE_UNAVAILABLE', {
      code: 'SIGN_OUT_UNAVAILABLE',
      message: 'Sign-out could not be confirmed',
    });
  }
}
