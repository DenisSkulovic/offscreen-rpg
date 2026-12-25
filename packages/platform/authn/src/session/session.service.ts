import type { Logger } from '@offscreen/observability';
import { APIError } from 'better-auth/api';

import type { CurrentUser } from '../schemas/current-user.schema.js';
import { currentUserSchema } from '../schemas/current-user.schema.js';
import { deriveOwnerTag } from './owner-tag.rules.js';
import type { SessionRepository } from './session.repository.js';
import type {
  FoundSession,
  SessionResolution,
  SessionSource,
} from './session.types.js';

/** Who is asking: the verified, stored session and its end. */
export class SessionService {
  constructor(
    /** Asked at each use: the instance is built after this service, which its hooks call. */
    private readonly auth: () => SessionSource,
    private readonly sessions: Pick<SessionRepository, 'deleteExpired'>,
    private readonly clock: () => Date,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  /** Rejects on a failure it cannot name, so that the host answers its sanitized error (AN-20). */
  async resolveSession(headers: Headers): Promise<SessionResolution> {
    let found: FoundSession | null;
    try {
      found = await this.readSession(headers);
    } catch (error) {
      if (this.isStoreFailure(error)) {
        return { kind: 'unavailable' };
      }
      throw error;
    }
    if (found === null) {
      return { kind: 'unauthenticated' };
    }
    return { kind: 'authenticated', user: this.toCurrentUser(found) };
  }

  /**
   * Runs before the SDK's own sign-out, which ignores a failed deletion. Any doubt that the session
   * is gone throws the refusal, and the cookie stays for another try (AN-28).
   */
  async revokeCurrentSession(headers: Headers | undefined): Promise<void> {
    if (headers === undefined || !(await this.isSessionEnded(headers))) {
      throw new APIError('SERVICE_UNAVAILABLE', {
        code: 'SIGN_OUT_UNAVAILABLE',
        message: 'Sign-out could not be confirmed',
      });
    }
  }

  /** Never rejects: the sign-in that carries the removal succeeds without it (AN-84). */
  async removeExpiredSessions(): Promise<void> {
    try {
      await this.sessions.deleteExpired(this.clock());
    } catch {
      this.logger.warn({}, 'expired sessions not removed');
    }
  }

  private async readSession(headers: Headers): Promise<FoundSession | null> {
    return await this.auth().api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }

  private isStoreFailure(error: unknown): boolean {
    return (
      error instanceof APIError && error.body?.code === 'FAILED_TO_GET_SESSION'
    );
  }

  private toCurrentUser({ user, session }: FoundSession): CurrentUser {
    return currentUserSchema.parse({
      id: user.id,
      name: user.name,
      email: user.email,
      ownerTag: deriveOwnerTag(this.auth().ownerTagKey, {
        userId: user.id,
        sessionId: session.id,
      }),
    });
  }

  /** True when the request carries no valid session, or its session is confirmed deleted. */
  private async isSessionEnded(headers: Headers): Promise<boolean> {
    try {
      const found = await this.readSession(headers);
      if (found === null) {
        return true;
      }
      // The SDK deletes the row and reads it back. The token is the one the server found.
      const { status } = await this.auth().api.revokeSession({
        headers,
        body: { token: found.session.token },
      });
      return status;
    } catch {
      return false;
    }
  }
}
