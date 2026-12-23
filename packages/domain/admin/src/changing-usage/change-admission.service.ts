import { ENTER_CONTROL } from '../authorizing/access.rules.js';
import type { AccessService } from '../authorizing/access.service.js';
import { refused } from '../authorizing/admin-result.mapper.js';
import type { AdminCaller } from '../authorizing/admin-result.types.js';
import type { AuditRepository } from '../authorizing/audit.repository.js';
import type { PermissionService } from '../authorizing/permission.service.js';
import type { UsageChange } from './change.types.js';

/** The grants, the durable audit row and a fresh session and grant check. */
export class ChangeAdmissionService {
  constructor(
    private readonly permissions: PermissionService,
    private readonly audit: AuditRepository,
    private readonly access: AccessService,
  ) {}

  async admit(caller: AdminCaller, change: UsageChange) {
    const allowed = await this.permit(caller, change);
    if (!allowed.ok) {
      return allowed;
    }
    await this.auditAttempt(caller, change, allowed.grant.designationId);
    const permissions = [ENTER_CONTROL, allowed.permission];
    const refusal = await this.access.whyNoLongerAllowed(caller, permissions);
    return refusal
      ? refused(refusal)
      : { ok: true as const, permission: allowed.permission, permissions };
  }

  /** The grant for the change, and for an account the target's existence. */
  private async permit(
    caller: AdminCaller,
    { targetUserId, action }: UsageChange,
  ) {
    if (targetUserId === null) {
      return this.permissions.checkUntargeted(caller, action);
    }
    // Existence only: a write grant does not disclose the account's summary.
    return this.permissions.checkExistingTarget(caller, action, targetUserId);
  }

  private async auditAttempt(
    caller: AdminCaller,
    change: UsageChange,
    designationId: string,
  ): Promise<void> {
    await this.audit.write([
      {
        actorUserId: caller.actorId,
        action: change.action,
        outcome: 'mutation-authorized',
        coverage: change.targetUserId === null ? 'platform' : 'subject',
        designationId,
        subjectUserId: change.targetUserId,
        correlationId: change.commandId,
      },
    ]);
  }
}
