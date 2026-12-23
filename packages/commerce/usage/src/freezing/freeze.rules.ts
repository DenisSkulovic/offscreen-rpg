import type { SetFreezeInput } from './freeze.schema.js';
import {
  conflict,
  type Conflict,
  type DenyReason,
} from '../finance/refusal.rules.js';

/* Whether a change of a freeze is recorded (USG-69), decided from what was read. */

type RecordedFreeze = Omit<SetFreezeInput, 'changeId' | 'expectedVersion'> & {
  readonly version: number;
};

/** The earlier answer to this change identity, if it was used. */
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

/** Why a new change is not recorded, if it is not. */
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
