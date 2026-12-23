import type { Permission } from '../authorizing/access.rules.js';
import type { AccessService } from '../authorizing/access.service.js';
import { refused } from '../authorizing/admin-result.mapper.js';
import type {
  AdminCaller,
  AdminResult,
} from '../authorizing/admin-result.types.js';
import type { FailureReporter } from '../failures/failure-reporter.service.js';
import type { ChangeAdmissionService } from './change-admission.service.js';
import { GrantExpired } from './change.errors.js';
import { decideChangeResult, findFailureCode } from './change.rules.js';
import type { Receipt, UsageChange, Written } from './change.types.js';
import type { UsageWriteService } from './usage-write.service.js';

interface Admitted {
  readonly permission: Permission;
  readonly permissions: readonly Permission[];
}

/*
 * One operator change to Usage. Before Usage is called, a refusal means nothing was saved.
 * Once Usage may have written, no answer may say that: anything unexpected from then on is
 * `outcome_unknown`.
 */
export class UsageChangeService {
  constructor(
    private readonly admission: ChangeAdmissionService,
    private readonly writes: UsageWriteService,
    private readonly access: AccessService,
    private readonly failures: FailureReporter,
  ) {}

  async apply(
    caller: AdminCaller,
    change: UsageChange,
  ): Promise<AdminResult<Receipt>> {
    const admitted = await this.admission.admit(caller, change);
    if (!admitted.ok) {
      return admitted;
    }
    // Still before Usage is called: a refusal or failure here saved nothing.
    if (!(await this.writes.namesTheirAccount(change))) {
      return decideChangeResult(change, {
        status: 'denied',
        reason: 'account_missing',
      });
    }
    try {
      return await this.writeAndAnswer(caller, change, admitted);
    } catch (error) {
      // Never the caller's "nothing was saved": the change may be in Usage's ledger.
      this.failures.report(change.step, error);
      return refused('outcome_unknown');
    }
  }

  /** Usage's write and the receipt's release. Usage may have saved the change. */
  private async writeAndAnswer(
    caller: AdminCaller,
    change: UsageChange,
    admitted: Admitted,
  ): Promise<AdminResult<Receipt>> {
    let written: Written;
    try {
      written = await this.writes.write(caller, change, admitted.permission);
    } catch (error) {
      if (error instanceof GrantExpired) {
        // Rolled back before commit: nothing was saved.
        return refused('not_available');
      }
      this.failures.report(change.step, error);
      written = { status: 'commitUnknown' };
    }
    const failureCode = findFailureCode(written);
    if (failureCode !== undefined) {
      this.failures.report(change.step, { code: failureCode });
    }
    return this.releaseReceipt(caller, change, admitted, written);
  }

  private async releaseReceipt(
    caller: AdminCaller,
    change: UsageChange,
    { permissions }: Admitted,
    written: Written,
  ): Promise<AdminResult<Receipt>> {
    const refusal = await this.access.whyNoLongerAllowed(caller, permissions);
    if (refusal === 'unauthenticated' || refusal === 'web_owner_changed') {
      return refused(refusal);
    }
    return refusal
      ? refused('outcome_unknown')
      : decideChangeResult(change, written);
  }
}
