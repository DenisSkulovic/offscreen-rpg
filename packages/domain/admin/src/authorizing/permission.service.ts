import { randomUUID } from 'node:crypto';
import type { AdminGrant } from '../admin.schema.js';
import type { AccountLookupService } from '../accounts/account-lookup.service.js';
import {
  ENTER_CONTROL,
  type GrantedAction,
  type Permission,
} from './access.rules.js';
import type { AccessService } from './access.service.js';
import { refused } from './admin-result.mapper.js';
import type { AdminCaller, AdminRefusal } from './admin-result.types.js';
import type { AuditRepository } from './audit.repository.js';

/** The grants a request needs, checked before anything about a user is disclosed. */
export class PermissionService {
  constructor(
    private readonly access: AccessService,
    private readonly audit: AuditRepository,
    private readonly lookup: AccountLookupService,
  ) {}

  /**
   * The control shell and one grant with no target. The refusal is not audited: no user was
   * named, so there is nothing to conceal.
   */
  checkUntargeted(caller: AdminCaller, action: GrantedAction) {
    if (!this.access.findGrant(caller.actorId, ENTER_CONTROL)) {
      return refused('forbidden');
    }
    const permission: Permission = { action, resourceUserId: null };
    const grant = this.access.findGrant(caller.actorId, permission);
    return grant
      ? { ok: true as const, grant, permission }
      : refused('not_available');
  }

  /** The grants for one action on one user. Nothing about the user is read yet. */
  async checkTarget(
    caller: AdminCaller,
    action: GrantedAction,
    targetUserId: string,
  ) {
    const shell = this.access.findGrant(caller.actorId, ENTER_CONTROL);
    if (!shell) {
      return refused('forbidden');
    }
    const permission: Permission = { action, resourceUserId: targetUserId };
    const grant = this.access.findGrant(caller.actorId, permission);
    if (!grant) {
      return this.refuseTarget(caller, action, shell);
    }
    return { ok: true as const, shell, grant, permission };
  }

  /** `checkTarget`, then the user must exist. Their summary is not disclosed. */
  async checkExistingTarget(
    caller: AdminCaller,
    action: GrantedAction,
    targetUserId: string,
  ) {
    const allowed = await this.checkTarget(caller, action, targetUserId);
    if (!allowed.ok) {
      return allowed;
    }
    if (!(await this.lookup.findSummary(targetUserId))) {
      return this.refuseTarget(caller, action, allowed.shell);
    }
    return allowed;
  }

  /**
   * A staff member asked about a user they may not touch, or who does not exist.
   * The audit row does not name that user, and the answer hides which it was.
   */
  async refuseTarget(
    caller: AdminCaller,
    action: GrantedAction,
    shell: AdminGrant,
  ): Promise<AdminRefusal> {
    await this.audit.write([
      {
        actorUserId: caller.actorId,
        action,
        outcome: 'denied',
        coverage: 'denial',
        designationId: shell.designationId,
        subjectUserId: null,
        correlationId: randomUUID(),
      },
    ]);
    return refused('not_available');
  }
}
