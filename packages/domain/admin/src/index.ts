/* Server only. The browser imports `@offscreen/admin/schemas`. */
export {
  createAdminLoginServices,
  createAdminServices,
} from './admin.module.js';
export type {
  AdminCaller,
  AdminResult,
} from './authorizing/admin-result.types.js';
export { expectedAllowanceRights } from './database-logins/grant-file.rules.js';
export type { DatabaseLoginService } from './database-logins/database-login.service.js';
export { errorCode } from './failures/failures.rules.js';
export type { LocalProfileService } from './local-profile/local-profile.service.js';
export type { AdminOperationsService } from './requests/admin-operations.service.js';
