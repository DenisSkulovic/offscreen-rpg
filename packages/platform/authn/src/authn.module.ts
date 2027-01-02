import type { Db } from '@offscreen/db';
import type { Logger } from '@offscreen/observability';
import type { BetterAuthOptions } from 'better-auth';

import type { Auth } from './better-auth/better-auth.client.js';
import { BetterAuthClient } from './better-auth/better-auth.client.js';
import { FailedCallbackClient } from './better-auth/failed-callback.client.js';
import { AccountClosureRepository } from './closure/account-closure.repository.js';
import { AccountClosureService } from './closure/account-closure.service.js';
import { AccountErasureService } from './closure/account-erasure.service.js';
import type { AuthConfig } from './config/auth-config.rules.js';
import { ExpiryService } from './session/expiry.service.js';
import { SessionRepository } from './session/session.repository.js';
import { SessionService } from './session/session.service.js';
import type { SessionSource } from './session/session.types.js';
import { UserRepository } from './users/user.repository.js';
import { UserDirectoryService } from './users/user-directory.service.js';

export interface AuthnServices {
  readonly auth: Auth;
  readonly sessions: SessionService;
  readonly users: UserDirectoryService;
  readonly closures: AccountClosureService;
}

/** For callers without a sign-in configuration: Admin and the local setup (AN-85). */
export function createUserDirectory(db: Db): UserDirectoryService {
  return new UserDirectoryService(new UserRepository(db));
}

/** For the hosts that ask about closures: the database and nothing of the sign-in. */
export function createAccountClosures(db: Db): AccountClosureService {
  return new AccountClosureService(new AccountClosureRepository(db), db);
}

/** For the run that erases closed accounts: the database and nothing of the sign-in. */
export function createAccountErasure(db: Db): AccountErasureService {
  return new AccountErasureService(new AccountClosureRepository(db));
}

/** For the command that clears what expired: the database and nothing of the sign-in. */
export function createExpiryService(db: Db): ExpiryService {
  return new ExpiryService(new SessionRepository(db), () => new Date());
}

/** For the host that signs users in. */
export function createAuthnServices(
  db: Db,
  config: AuthConfig,
  logger: Pick<Logger, 'warn' | 'error'>,
): AuthnServices {
  const sessions = createSessions(db, () => auth, logger);
  const auth: Auth = new BetterAuthClient(
    db,
    config,
    sessions,
    new FailedCallbackClient(config.origin, logger),
  ).createInstance();
  return {
    auth,
    sessions,
    users: createUserDirectory(db),
    closures: createAccountClosures(db),
  };
}

/** The options alone, for schema generation and for test fixtures with an instance of their own. */
export function authOptions(
  db: Db,
  config: AuthConfig,
  logger: Pick<Logger, 'warn' | 'error'>,
): BetterAuthOptions {
  const noInstance = () => {
    // Only the request hook asks for the instance, and the bare options have none.
    throw new Error('the bare options have no instance');
  };
  const sessions = createSessions(db, noInstance, logger);
  const failedCallback = new FailedCallbackClient(config.origin, logger);
  return new BetterAuthClient(db, config, sessions, failedCallback).options();
}

function createSessions(
  db: Db,
  auth: () => SessionSource,
  logger: Pick<Logger, 'warn'>,
): SessionService {
  return new SessionService(auth, new AccountClosureRepository(db), logger);
}
