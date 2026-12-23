import {
  conflict,
  type Conflict,
  type DenyReason,
} from '../../transaction/refusal.rules.js';
import type { SetFreezeInput } from './account.schema.js';

/* Whether a payer may spend, and whether a change of a freeze is recorded, decided from what was read. */

/** The latest recorded change of one freeze, of an account or of the platform. */
export interface FreezeState {
  readonly frozen: boolean;
  readonly version: number;
  readonly operatorId: string;
  readonly reason: string;
  readonly changedAt: string;
}

/** USG-13, USG-70: why the account cannot spend, if it cannot. */
export function payerRefusal(payer: {
  readonly exists: boolean;
  /** Whether the account or the platform is frozen. */
  readonly frozen: boolean;
}): DenyReason | undefined {
  if (!payer.exists) {
    return 'payer_missing';
  }
  return payer.frozen ? 'frozen' : undefined;
}

type RecordedFreeze = Omit<SetFreezeInput, 'changeId' | 'expectedVersion'> & {
  readonly version: number;
};

/** USG-69: the earlier answer to this change identity, if it was used. */
export function replayedFreeze(
  recorded: RecordedFreeze | undefined,
  change: SetFreezeInput,
):
  | { readonly status: 'existing'; readonly version: number }
  | Conflict
  | undefined {
  if (recorded === undefined) {
    return undefined;
  }
  const same =
    recorded.accountId === change.accountId &&
    recorded.frozen === change.frozen &&
    recorded.version === (change.expectedVersion ?? 0) + 1 &&
    recorded.operatorId === change.operatorId &&
    recorded.reason === change.reason;
  return same ? { status: 'existing', version: recorded.version } : conflict;
}

/** USG-69: why a new change is not recorded, if it is not. */
export function freezeRefusal(
  change: SetFreezeInput,
  facts: {
    /** Whether the account it names exists; true for the platform. */
    readonly subjectExists: boolean;
    /** The version of the latest change; null where nothing was recorded. */
    readonly currentVersion: number | null;
  },
): DenyReason | undefined {
  if (!facts.subjectExists) {
    return 'account_missing';
  }
  return facts.currentVersion === change.expectedVersion
    ? undefined
    : 'version_mismatch';
}
