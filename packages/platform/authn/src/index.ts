export {
  authOptions,
  createAccountClosures,
  /** @public The run that erases closed accounts calls it, which is not built yet (#409). */
  createAccountErasure,
  createAuthnServices,
  createUserDirectory,
} from './authn.module.js';
export type { AuthnServices } from './authn.module.js';
export type { Auth } from './better-auth/better-auth.client.js';
export { AccountClosureService } from './closure/account-closure.service.js';
export type { AccountErasureService } from './closure/account-erasure.service.js';
export { readAuthConfig } from './config/auth-config.rules.js';
export type { AuthConfig } from './config/auth-config.rules.js';
export { SessionService } from './session/session.service.js';
export type { SessionResolution } from './session/session.types.js';
export {
  OWNER_TAG_HEADER,
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from './session/owner-tag.rules.js';
export type { OwnerTagRefusal } from './session/owner-tag.rules.js';
export type { UserDirectoryService } from './users/user-directory.service.js';
export type { UserSummaryForAdmin } from './users/user-summary.mapper.js';
// The Better Auth pieces an HTTP host needs. Hosts take them from here, not from their own
// `better-auth` dependency, so that one copy is loaded: the one whose errors
// `SessionService` recognizes.
export { APIError } from 'better-auth/api';
export { parseCookies } from 'better-auth/cookies';
export { toNodeHandler } from 'better-auth/node';
