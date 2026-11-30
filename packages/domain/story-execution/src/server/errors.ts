/** Shared finite refusal class and failure classification (CONSTRUCTION 2.1). */
import { DatabaseTransactionError } from '@offscreen/db';
import type { Reason } from './authority.js';
import { REASONS } from './authority.js';
import type { ActivityName } from './dispatch-types.js';

export type RefusalReason =
  | Reason
  | 'pending-binding'
  | 'stale'
  | 'missing'
  | 'invalid-input'
  | 'provenance'
  | 'disclosure'
  | 'receipt-absent'
  | 'permit-invalid'
  | 'conflict'
  | 'denied'
  | 'limit-reached'
  | 'owner-uncertain';

const REFUSAL_REASONS: ReadonlySet<string> = new Set<string>([
  ...REASONS,
  'pending-binding',
  'stale',
  'missing',
  'invalid-input',
  'provenance',
  'disclosure',
  'receipt-absent',
  'permit-invalid',
  'conflict',
  'denied',
  'limit-reached',
  'owner-uncertain',
]);

export class CustodyRefusal extends Error {
  readonly reason: RefusalReason;
  constructor(reason: RefusalReason) {
    if (!REFUSAL_REASONS.has(reason)) {
      throw new TypeError('invalid custody refusal reason');
    }
    super(reason);
    this.name = 'CustodyRefusal';
    this.reason = reason;
  }
}

export type TerminalStatus =
  'denied' | 'failed' | 'limit-reached' | 'uncertain';
export type FailureClass = Readonly<{
  reason: RefusalReason | 'db-transient' | 'internal-failure';
  retryable: boolean;
  terminalStatus: TerminalStatus | null;
}>;

const TRANSIENT = new Set([
  'unavailable',
  'timeout',
  'cancelled',
  'serialization',
  'deadlock',
  'lock-timeout',
  'saturated',
  'commit-unknown',
]);

function terminalFor(reason: RefusalReason): TerminalStatus | null {
  switch (reason) {
    case 'denied':
      return 'denied';
    case 'invalid-result':
      return 'failed';
    case 'limit-reached':
      return 'limit-reached';
    case 'owner-uncertain':
      return 'uncertain';
    default:
      return null;
  }
}

/**
 * Recognizes only a genuine local CustodyRefusal instance, or a DatabaseTransactionError of
 * category application whose DIRECT cause is one. No cause walking, name/string/code matching.
 */
export function classifyFailure(
  error: unknown,
  activityName: ActivityName | null,
): FailureClass {
  let refusal: CustodyRefusal | null = null;
  if (error instanceof CustodyRefusal) {
    refusal = error;
  } else if (
    error instanceof DatabaseTransactionError &&
    error.category === 'application' &&
    error.cause instanceof CustodyRefusal
  ) {
    refusal = error.cause;
  }
  if (refusal !== null && REFUSAL_REASONS.has(refusal.reason)) {
    const reason = refusal.reason;
    if (reason === 'pending-binding') {
      return activityName === 'gate'
        ? { reason, retryable: true, terminalStatus: null }
        : {
            reason: 'internal-failure',
            retryable: false,
            terminalStatus: null,
          };
    }
    return { reason, retryable: false, terminalStatus: terminalFor(reason) };
  }
  if (
    error instanceof DatabaseTransactionError &&
    TRANSIENT.has(error.category)
  ) {
    return { reason: 'db-transient', retryable: true, terminalStatus: null };
  }
  return { reason: 'internal-failure', retryable: false, terminalStatus: null };
}
