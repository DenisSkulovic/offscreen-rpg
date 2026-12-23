/* Server only. The browser imports `@offscreen/admin/schemas`. */
export {
  createAdminLoginServices,
  createAdminServices,
} from './admin.module.js';
export type { AdminCaller, AdminResult } from './access/admin-result.types.js';
export { expectedAllowanceRights } from './local-setup/grant-file.rules.js';
export { errorCode } from './failures/failures.rules.js';
export type { LocalSetupService } from './local-setup/local-setup.service.js';
export type { AdminOperationsService } from './operations/admin-operations.service.js';
