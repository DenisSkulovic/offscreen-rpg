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
  findLocalAdminUserIdByEmail,
  readAdminAccount,
  readAdminAccounts,
} from './admin-accounts.js';
export type { AdminAccountRecord } from './admin-accounts.js';
