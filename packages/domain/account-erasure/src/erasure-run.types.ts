import type { AccountErasureService } from '@offscreen/authn';

export interface ErasureRunReport {
  /** Accounts of which nothing private is left. */
  readonly erased: number;
  /** Accounts that a later run takes again. */
  readonly unfinished: number;
  /** Read after the accounts of this run (AE-11). */
  readonly overdue: Awaited<ReturnType<AccountErasureService['readOverdue']>>;
}
