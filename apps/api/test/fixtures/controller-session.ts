// The signed-in session behind a controller that looks it up again: the API's own session check over
// a stubbed Authn session service, whose answer the case changes.
import type { SessionService } from '@offscreen/authn';
import { AuthOperations } from '../../src/modules/auth/auth-operations.state.js';
import { SessionCheckService } from '../../src/modules/auth/session-check.service.js';
import { stub } from './stub.js';

type Resolution = Awaited<ReturnType<SessionService['resolveSession']>>;

export const USER = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: 'tag-1',
};

export function sessionCheck() {
  const session: { now: Resolution; lookups: number } = {
    now: { status: 'authenticated', actor: { userId: USER.id }, user: USER },
    lookups: 0,
  };
  const checks = new SessionCheckService(
    stub<SessionService>({
      resolveSession: () => {
        session.lookups += 1;
        return Promise.resolve(session.now);
      },
    }),
    new AuthOperations(),
  );
  return { checks, session };
}
