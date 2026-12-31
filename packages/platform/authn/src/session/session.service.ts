import type { Logger } from '@offscreen/observability';
import { APIError } from 'better-auth/api';

import type { AccountClosureRepository } from '../closure/account-closure.repository.js';
import { restorableUntil } from '../closure/closure.rules.js';
import type { CurrentUser } from '../schemas/current-user.schema.js';
import { currentUserSchema } from '../schemas/current-user.schema.js';
import { deriveAccountTag } from './account-tag.rules.js';
import { toFailureCode } from './failure-code.rules.js';
import {
  checkOwnerTag,
  deriveOwnerTag,
  OWNER_TAG_HEADER,
} from './owner-tag.rules.js';
import type { OwnerTagRefusal } from './owner-tag.rules.js';
import type {
  FoundSession,
  SessionResolution,
  SessionSource,
} from './session.types.js';

const TAG_REFUSALS: Readonly<
  Record<
    OwnerTagRefusal,
    Readonly<{
      readonly status: 'PRECONDITION_REQUIRED' | 'BAD_REQUEST' | 'CONFLICT';
      readonly code: string;
    }>
  >
> = {
  missing: { status: 'PRECONDITION_REQUIRED', code: 'OWNER_TAG_MISSING' },
  malformed: { status: 'BAD_REQUEST', code: 'OWNER_TAG_MALFORMED' },
  changed: { status: 'CONFLICT', code: 'OWNER_TAG_CHANGED' },
};

/** Who is asking: the verified, stored session and its end. */
export class SessionService {
  constructor(
    /** Asked at each use: the instance is built after this service, which its hooks call. */
    private readonly auth: () => SessionSource,
    private readonly closures: Pick<AccountClosureRepository, 'readClosedAt'>,
    private readonly logger: Pick<Logger, 'warn'>,
  ) {}

  /** Rejects on a failure it cannot name, so that the host answers its sanitized error (AN-20). */
  async resolveSession(headers: Headers): Promise<SessionResolution> {
    let found: FoundSession | null;
    try {
      found = await this.readSession(headers);
    } catch (error) {
      if (this.isStoreFailure(error)) {
        this.reportFailedRead(error);
        return { kind: 'unavailable' };
      }
      throw error;
    }
    if (found === null) {
      return { kind: 'unauthenticated' };
    }
    return await this.resolveFoundSession(found);
  }

  /**
   * Runs before the SDK's own sign-out, which ignores a failed deletion. A request without a valid
   * session has nothing to end; one with a session needs its tag (AN-94). Any doubt that the session
   * is gone throws the refusal, and the cookie stays for another try (AN-28).
   */
  async revokeCurrentSession(headers: Headers | undefined): Promise<void> {
    if (headers === undefined) {
      throw this.unconfirmed();
    }
    const found = await this.readSessionToEnd(headers);
    if (found === null) {
      return;
    }
    this.requireOwnTag(headers, found);
    if (!(await this.isRevoked(headers, found))) {
      throw this.unconfirmed();
    }
  }

  private async readSession(headers: Headers): Promise<FoundSession | null> {
    return await this.auth().api.getSession({
      headers,
      query: { disableCookieCache: true, disableRefresh: true },
    });
  }

  /** The closure is read at every use, so a session made after the account closed opens nothing. */
  private async resolveFoundSession(
    found: FoundSession,
  ): Promise<SessionResolution> {
    let closedAt: Date | undefined;
    try {
      closedAt = await this.closures.readClosedAt(found.user.id);
    } catch (error) {
      this.reportFailedRead(error);
      return { kind: 'unavailable' };
    }
    const user = this.toCurrentUser(found);
    return closedAt === undefined
      ? { kind: 'authenticated', user }
      : {
          kind: 'closed',
          user,
          sessionId: found.session.id,
          closedAt,
          restorableUntil: restorableUntil(closedAt),
        };
  }

  private isStoreFailure(error: unknown): boolean {
    return (
      error instanceof APIError && error.body?.code === 'FAILED_TO_GET_SESSION'
    );
  }

  /** The SDK logs nothing here (AN-44), so only this says why. */
  private reportFailedRead(error: unknown): void {
    this.logger.warn({ code: toFailureCode(error) }, 'session not read');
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
      accountTag: deriveAccountTag(this.auth().accountTagKey, user.id),
    });
  }

  private async readSessionToEnd(
    headers: Headers,
  ): Promise<FoundSession | null> {
    try {
      return await this.readSession(headers);
    } catch (error) {
      this.reportFailedRead(error);
      throw this.unconfirmed();
    }
  }

  private requireOwnTag(headers: Headers, found: FoundSession): void {
    // Repeated headers arrive joined, which is no tag.
    const sent = headers.get(OWNER_TAG_HEADER);
    const refusal = checkOwnerTag(
      sent === null ? [] : [sent],
      this.toCurrentUser(found).ownerTag,
    );
    if (refusal !== undefined) {
      const { status, code } = TAG_REFUSALS[refusal];
      throw new APIError(status, {
        code,
        message: 'Sign-out does not carry the tag of its session',
      });
    }
  }

  /** The SDK deletes the row and reads it back. The token is the one the server found. */
  private async isRevoked(
    headers: Headers,
    { session }: FoundSession,
  ): Promise<boolean> {
    try {
      const { status } = await this.auth().api.revokeSession({
        headers,
        body: { token: session.token },
      });
      return status;
    } catch {
      return false;
    }
  }

  private unconfirmed(): APIError {
    return new APIError('SERVICE_UNAVAILABLE', {
      code: 'SIGN_OUT_UNAVAILABLE',
      message: 'Sign-out could not be confirmed',
    });
  }
}
