import { BetterAuthClient } from './better-auth/better-auth.client.js';
import type { AuthConfig } from './config/auth-config.rules.js';
import type { AuthDatabase } from './db/drizzle.mapper.js';
import { SessionRepository } from './session/session.repository.js';
import { SessionService } from './session/session.service.js';
import { UserDirectoryService } from './users/user-directory.service.js';
import { UserRepository } from './users/user.repository.js';

export type AuthnServices = Readonly<{
  auth: ReturnType<BetterAuthClient['createInstance']>;
  sessions: SessionService;
  users: UserDirectoryService;
}>;

/** For callers with no sign-in configuration: Admin and local setup. */
export function createUserDirectory(db: AuthDatabase): UserDirectoryService {
  return new UserDirectoryService(new UserRepository(db));
}

/** For the host that signs users in. */
export function createAuthnServices(
  db: AuthDatabase,
  config: AuthConfig,
): AuthnServices {
  const sessions: SessionService = new SessionService(
    () => auth,
    new SessionRepository(db),
  );
  const auth = new BetterAuthClient(db, config, sessions).createInstance();
  return { auth, sessions, users: createUserDirectory(db) };
}

/** The fixed options, for schema generation and test fixtures that build their own instance. */
export function authOptions(db: AuthDatabase, config: AuthConfig) {
  const sessions = new SessionService(() => {
    // Only the request hook reads the instance, and options() carries none.
    throw new Error('authOptions has no instance');
  }, new SessionRepository(db));
  return new BetterAuthClient(db, config, sessions).options();
}
