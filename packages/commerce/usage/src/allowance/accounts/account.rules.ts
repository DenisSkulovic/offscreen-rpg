import { conflict } from '../../transaction/refusal.rules.js';
import type { Conflict, RefusalCode } from '../../transaction/refusal.rules.js';
import type { SetFreezeInput } from './account.schema.js';

/** The latest recorded change of one freeze, of an account or of the platform. */
export interface FreezeState {
  readonly frozen: boolean;
  readonly version: number;
  readonly operatorId: string;
  readonly reason: string;
  readonly changedAt: string;
}

interface PayerFacts {
  readonly exists: boolean;
  /** Whether the account or the platform is frozen. */
  readonly frozen: boolean;
}

type RecordedFreeze = Omit<SetFreezeInput, 'changeId' | 'expectedVersion'> & {
  readonly version: number;
};

interface FreezeFacts {
  /** Whether the account it names exists; true for the platform. */
  readonly subjectExists: boolean;
  /** The version of the latest change; null where nothing was recorded. */
  readonly currentVersion: number | null;
}

/** Why the account cannot spend, if it cannot (USG-13, USG-70). */
export function payerRefusal(payer: PayerFacts): RefusalCode | undefined {
  if (!payer.exists) {
    return 'payer_missing';
  }
  return payer.frozen ? 'frozen' : undefined;
}

/** The earlier answer to this change identity, if it was used (USG-192, USG-193). */
export function replayedFreeze(
  recorded: RecordedFreeze | undefined,
  change: SetFreezeInput,
):
  | { readonly kind: 'existing'; readonly version: number }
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
  return same ? { kind: 'existing', version: recorded.version } : conflict;
}

/** Why a new change is not recorded, if it is not (USG-191, USG-194). */
export function freezeRefusal(
  change: SetFreezeInput,
  { subjectExists, currentVersion }: FreezeFacts,
): RefusalCode | undefined {
  if (!subjectExists) {
    return 'account_missing';
  }
  return currentVersion === change.expectedVersion
    ? undefined
    : 'version_mismatch';
}
