import { Inject, Injectable } from '@nestjs/common';
import { SessionService } from '@offscreen/authn';
import type { CurrentUser } from '@offscreen/authn/schemas';
import type { Request } from 'express';
import { AuthOperations } from './auth-operations.state.js';

export type AuthenticatedRequest = Request & {
  user: CurrentUser;
  /** Set only where a route admits the session of a closed account (API-131). */
  closure?:
    | Readonly<{
        sessionId: string;
        closedAt: Date;
        restorableUntil: Date;
      }>
    | undefined;
};

/** Who a request's session is, and whether that session still stands later. */
@Injectable()
export class SessionCheckService {
  constructor(
    @Inject(SessionService) private readonly sessions: SessionService,
    private readonly operations: AuthOperations,
  ) {}

  /** Only the cookie crosses into the SDK; no other caller header can influence the lookup. */
  lookUp(request: Request) {
    const headers = new Headers();
    if (request.headers.cookie) {
      headers.set('cookie', request.headers.cookie);
    }
    return this.operations.run(() => this.sessions.resolveSession(headers));
  }

  /**
   * For work that outlives the guard: a fresh look at the session that opened the request.
   * The owner tag binds user and session, so a different session of the same user is `changed`.
   */
  recheck(
    request: AuthenticatedRequest,
  ): () => Promise<'current' | 'changed' | 'unauthenticated' | 'unavailable'> {
    const { id, ownerTag } = request.user;
    return async () => {
      const now = await this.lookUp(request);
      if (now.kind !== 'authenticated') {
        // A closed account is refused as no session is (AN-118).
        return now.kind === 'unavailable' ? 'unavailable' : 'unauthenticated';
      }
      return now.user.id === id && now.user.ownerTag === ownerTag
        ? 'current'
        : 'changed';
    };
  }

  /**
   * The same look as the yes or no of a stream's permission (API-140): it throws when the session
   * could not be looked up, so that no answer is not taken for a no.
   */
  stillStands(request: AuthenticatedRequest): () => Promise<boolean> {
    const recheck = this.recheck(request);
    return async () => {
      const found = await recheck();
      if (found === 'unavailable') {
        throw new Error('the session could not be looked up');
      }
      return found === 'current';
    };
  }
}
