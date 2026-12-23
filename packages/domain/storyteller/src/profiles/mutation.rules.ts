import type { MemberRole } from '../db/tables/index.js';
import type {
  MutationResult,
  ReceiptRow,
  Refusal,
  RevisionRow,
} from './profile.types.js';
import { Rollback } from './rollback.errors.js';

/** A stored receipt answers the same request and conflicts with any other. */
export function decideReplay(
  receipt: ReceiptRow,
  digest: string,
): MutationResult {
  if (receipt.requestDigest !== digest) {
    return { status: 'operation-conflict' };
  }
  return {
    status: 'applied',
    profileId: receipt.resultProfileId,
    revisionId: receipt.resultRevisionId,
    replayed: true,
  };
}

/** The compare-and-swap on the head revision the caller last saw. */
export function decideExpectedHead(
  head: RevisionRow | undefined,
  expectedRevisionId: string,
): { status: 'current'; head: RevisionRow } | Refusal {
  if (!head) {
    return { status: 'not-available' };
  }
  return head.id === expectedRevisionId
    ? { status: 'current', head }
    : { status: 'stale-revision', headRevisionId: head.id };
}

/** Whether the change takes ownership from a current owner; `next` is null on removal. */
export const dropsOwner = (
  current: MemberRole | null,
  next: MemberRole | null,
): boolean => current === 'OWNER' && next !== 'OWNER';

/** A `Rollback` is its business outcome; any other error stays thrown. */
export function decideRollback(error: unknown): Refusal {
  if (error instanceof Rollback) {
    return error.outcome;
  }
  throw error;
}
