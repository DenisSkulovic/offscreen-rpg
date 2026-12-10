/* Server only. The browser imports `@offscreen/admin/schemas`. */
export type { AdminCaller, AdminResult } from './authorization.js';
export {
  allowanceRoleExists,
  checkAllowanceDatabaseRole,
  checkRuntimeDatabaseRole,
  expectedAllowanceRights,
} from './db/permissions.js';
export { errorCode } from './failures.js';
export { readLocalAdminProfile } from './local-profile.js';
export { createAdminOperations, type AdminOperations } from './operations.js';
/* The API builds the Usage side through here; only this package imports it. */
export { createAccountAdministration } from '@offscreen/usage/administration';
