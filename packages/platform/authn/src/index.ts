export { createAuth, authOptions } from './auth.js';
export type { Auth, AuthDatabase } from './auth.js';
export { readAuthConfig } from './config.js';
export type { AuthConfig } from './config.js';
export { resolveSession } from './session.js';
export type { AuthenticatedUser, SessionResolution } from './session.js';
export {
  OWNER_TAG_HEADER,
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from './owner-tag.js';
export type { OwnerTagCheck } from './owner-tag.js';
export {
  findUserIdByEmailForAdminSetup,
  readUserSummariesForAdmin,
  readUserSummaryForAdmin,
} from './db/queries.js';
export type { UserSummaryForAdmin } from './db/queries.js';
// The Better Auth pieces an HTTP host needs. Hosts take them from here, not from their own
// `better-auth` dependency, so that one copy is loaded: the one whose errors
// `resolveSession` recognizes.
export { APIError } from 'better-auth/api';
export { parseCookies } from 'better-auth/cookies';
export { toNodeHandler } from 'better-auth/node';
