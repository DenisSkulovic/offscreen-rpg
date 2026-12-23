import type { Executor } from '@offscreen/db';
import type { AdminGrant } from '../schemas.js';
import type { FailureReporter } from '../failures/failure-reporter.service.js';
import {
  coversPermission,
  ENTER_CONTROL,
  listUnexpiredGrants,
  toLapsedRefusal,
  toSessionRefusal,
  trustGrants,
  type Designation,
  type Permission,
} from './access.rules.js';
import type {
  AdminCaller,
  AdminRefusalCode,
  SessionCheck,
} from './admin-result.types.js';
import type { DatabaseClockRepository } from './database-clock.repository.js';

/** Who may do what now. The grants are fixed for the life of the process. */
export class AccessService {
  private readonly designation: Designation;

  constructor(
    designation: Designation,
    private readonly now: () => Date,
    private readonly failures: FailureReporter,
    private readonly clock: DatabaseClockRepository,
  ) {
    this.designation = trustGrants(designation);
  }

  get environment(): string {
    return this.designation.environment;
  }

  findGrant(actorId: string, permission: Permission): AdminGrant | undefined {
    return this.listUnexpiredGrants(actorId).find((grant) =>
      coversPermission(grant, permission),
    );
  }

  listUnexpiredGrants(actorId: string): AdminGrant[] {
    return listUnexpiredGrants(this.designation.grants, actorId, this.now());
  }

  /** Whether the shell and the exact grant are both unexpired by the database clock. */
  async isCurrentAtDatabase(
    executor: Executor,
    actorId: string,
    permission: Permission,
  ): Promise<boolean> {
    const shell = this.findGrant(actorId, ENTER_CONTROL);
    const exact = this.findGrant(actorId, permission);
    if (!shell || !exact) {
      return false;
    }
    return this.clock.areUnexpired(executor, [
      shell.expiresAt,
      exact.expiresAt,
    ]);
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
      this.failures.report('session-check', error);
      return 'unavailable';
    }
    const refusal = toSessionRefusal(session);
    if (refusal === 'unavailable') {
      this.failures.report('session-check', undefined);
    }
    return refusal;
  }
}
