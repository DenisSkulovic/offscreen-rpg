import { randomUUID } from 'node:crypto';
import type { UserDirectoryService } from '@offscreen/authn';
import type { Executor } from '@offscreen/db';
import type { AdminGrant } from '../schemas/index.js';
import type { FailureLog } from '../failures/failure-log.client.js';
import { inStep } from '../failures/failures.mapper.js';
import type { AccessRepository } from './access.repository.js';
import type { AuditEntry } from './audit.types.js';
import {
  coversPermission,
  ENTER_CONTROL,
  listUnexpiredGrants,
  toLapsedRefusal,
  toSessionRefusal,
  trustGrants,
  type Designation,
  type GrantedAction,
  type Permission,
} from './access.rules.js';
import { refused, succeeded } from './admin-result.mapper.js';
import type {
  AdminCaller,
  AdminRefusal,
  AdminRefusalCode,
  AdminResult,
  SessionCheck,
} from './admin-result.types.js';
import { toChangeEntry, toDenialEntry } from './audit.mapper.js';

/**
 * Who may do what now, and the audit row written before anything is disclosed or changed.
 * The grants are fixed for the life of the process.
 */
export class AccessService {
  private readonly designation: Designation;

  constructor(
    designation: Designation,
    private readonly now: () => Date,
    private readonly log: FailureLog,
    private readonly records: AccessRepository,
    private readonly users: Pick<UserDirectoryService, 'readSummary'>,
  ) {
    this.designation = trustGrants(designation);
  }

  get environment(): string {
    return this.designation.environment;
  }

  /** When what a response shows was observed. */
  observedAt(): string {
    return this.now().toISOString();
  }

  findGrant(actorId: string, permission: Permission): AdminGrant | undefined {
    return this.listUnexpiredGrants(actorId).find((grant) =>
      coversPermission(grant, permission),
    );
  }

  listUnexpiredGrants(actorId: string): AdminGrant[] {
    return listUnexpiredGrants(this.designation.grants, actorId, this.now());
  }

  /**
   * The control shell and one grant with no target. The refusal is not audited: no user was
   * named, so there is nothing to conceal.
   */
  checkUntargeted(caller: AdminCaller, action: GrantedAction) {
    if (!this.findGrant(caller.actorId, ENTER_CONTROL)) {
      return refused('forbidden');
    }
    const permission: Permission = { action, resourceUserId: null };
    const grant = this.findGrant(caller.actorId, permission);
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
    const shell = this.findGrant(caller.actorId, ENTER_CONTROL);
    if (!shell) {
      return refused('forbidden');
    }
    const permission: Permission = { action, resourceUserId: targetUserId };
    const grant = this.findGrant(caller.actorId, permission);
    if (!grant) {
      return this.refuseTarget(action, shell);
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
    const found = await inStep(
      'account-lookup',
      this.users.readSummary(targetUserId),
    );
    if (!found) {
      return this.refuseTarget(action, allowed.shell);
    }
    return allowed;
  }

  /**
   * A staff member asked about a user they may not touch, or who does not exist.
   * The audit row does not name that user, and the answer hides which it was.
   */
  async refuseTarget(
    action: GrantedAction,
    shell: AdminGrant,
  ): Promise<AdminRefusal> {
    await this.records.writeAudit([toDenialEntry(shell, action, randomUUID())]);
    return refused('not_available');
  }

  /**
   * A change to one account, or with no target to the platform: the grant, the durable audit
   * row, then the session and grants again. Only after that may Usage be called.
   */
  async admitChange(
    caller: AdminCaller,
    change: {
      action: GrantedAction;
      targetUserId: string | null;
      commandId: string;
    },
  ) {
    const { action, targetUserId } = change;
    // Existence only: a write grant does not disclose the account's summary.
    const allowed =
      targetUserId === null
        ? this.checkUntargeted(caller, action)
        : await this.checkExistingTarget(caller, action, targetUserId);
    if (!allowed.ok) {
      return allowed;
    }
    await this.records.writeAudit([toChangeEntry(allowed.grant, change)]);
    const permissions = [ENTER_CONTROL, allowed.permission];
    const refusal = await this.whyNoLongerAllowed(caller, permissions);
    return refusal
      ? refused(refusal)
      : { ok: true as const, permission: allowed.permission, permissions };
  }

  /** Whether the shell and the exact grant are both unexpired by the database clock. */
  async isCurrentAtDatabase(
    actorId: string,
    permission: Permission,
    executor?: Executor,
  ): Promise<boolean> {
    const shell = this.findGrant(actorId, ENTER_CONTROL);
    const exact = this.findGrant(actorId, permission);
    if (!shell || !exact) {
      return false;
    }
    return this.records.areUnexpired(
      [shell.expiresAt, exact.expiresAt],
      executor,
    );
  }

  /**
   * One read of Usage with the grants checked by the database clock before reading and again
   * before anything is released or audited.
   */
  async readWhileGranted<T>(
    caller: AdminCaller,
    permission: Permission,
    read: () => Promise<T>,
  ): Promise<AdminResult<T>> {
    const isCurrent = () =>
      inStep(
        'grant-check',
        this.isCurrentAtDatabase(caller.actorId, permission),
      );
    if (!(await isCurrent())) {
      return refused('not_available');
    }
    const value = await inStep('usage-read', read());
    return (await isCurrent()) ? succeeded(value) : refused('not_available');
  }

  /** The last steps of a read: the audit row, then the session and grants again. */
  async releaseAudited<T>(
    caller: AdminCaller,
    entries: readonly AuditEntry[],
    permissions: readonly Permission[],
    response: T,
  ): Promise<AdminResult<T>> {
    await this.records.writeAudit(entries);
    return this.releaseUnaudited(caller, permissions, response);
  }

  /** For a read that names no account, so it writes no audit row. */
  async releaseUnaudited<T>(
    caller: AdminCaller,
    permissions: readonly Permission[],
    response: T,
  ): Promise<AdminResult<T>> {
    const refusal = await this.whyNoLongerAllowed(caller, [
      ENTER_CONTROL,
      ...permissions,
    ]);
    return refusal ? refused(refusal) : succeeded(response);
  }

  /** Check again, right before releasing a result or starting a change. */
  async whyNoLongerAllowed(
    caller: AdminCaller,
    permissions: readonly Permission[],
  ): Promise<AdminRefusalCode | undefined> {
    const refusal = await this.recheckSession(caller);
    if (refusal) {
      return refusal;
    }
    const lapsed = permissions.find(
      (permission) => !this.findGrant(caller.actorId, permission),
    );
    return lapsed && toLapsedRefusal(lapsed);
  }

  private async recheckSession(
    caller: AdminCaller,
  ): Promise<AdminRefusalCode | undefined> {
    let session: SessionCheck;
    try {
      session = await caller.recheckSession();
    } catch (error) {
      this.log.report('session-check', error);
      return 'unavailable';
    }
    const refusal = toSessionRefusal(session);
    if (refusal === 'unavailable') {
      this.log.report('session-check', undefined);
    }
    return refusal;
  }
}
