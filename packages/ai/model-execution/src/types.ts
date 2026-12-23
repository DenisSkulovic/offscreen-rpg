import type { Db, Tx } from '@offscreen/db';
import type {
  PreparedWire,
  StepInvocationService,
  StepRequest,
  UnitPrices,
} from '@offscreen/models/execution';
import type { UsageOperations } from '@offscreen/usage/composition';
import type { modelCall } from './db/tables.js';

/** The consumer's text scope and the lock that serializes every write and erasure of it (TV-27). */
export interface CallScope {
  readonly id: string;
  /** Takes the consumer's lock for the scope inside `tx`. */
  readonly lock: (tx: Tx) => Promise<void>;
}

/** What one call needs from its consumer: identities, hooks, the money and the exact request. */
export interface ModelCallInput {
  /** The Usage operation the consumer admitted; with `ordinal` it identifies the call (MEX-1). */
  readonly operationId: string;
  /** The execution the operation is bound to. */
  readonly execution: string;
  /** 1-based position of the call in its operation. */
  readonly ordinal: number;
  readonly scope: CallScope;
  /**
   * The consumer's re-check, run inside the dispatch transaction after the scope lock (MEX-6). It only
   * reads, makes no Usage call and returns false when its subject no longer exists (MEX-7).
   */
  readonly admit: (tx: Tx) => Promise<boolean>;
  readonly route: {
    readonly source: string;
    readonly provider: string;
    readonly item: string;
    /** The upstream execution host, recorded as evidence (SP-202). */
    readonly host: string;
  };
  /** The consumer's identifiers for the call's span; never content (MEX-53). */
  readonly traceAttributes?: Readonly<Record<string, string>>;
  /** The exact input to record before it is sent. */
  readonly inputText: string;
  /** The cutoff; only the first run of a call fixes it, a replay keeps the stored one (MEX-2). */
  readonly deadline: Date;
  readonly request: StepRequest;
  /** The amount to reserve for the exact wire, in microusd. */
  readonly quote: (wire: PreparedWire) => bigint;
  /** The route's prices, at which a reply without a usable cost is rated (MEX-13). */
  readonly prices: UnitPrices;
}

/** Where the package reaches Usage: the real one unless a unit test gives its fake (USG-72). */
export interface UsageSource {
  readonly usage?: UsageOperations | undefined;
}

export interface ModelCallDeps extends UsageSource {
  readonly db: Db;
  readonly invoker: Pick<StepInvocationService, 'prepareWire' | 'invoke'>;
  readonly clock: () => Date;
}

/** A tool call a cancelled step proposed and the consumer must now record as never invoked (MEX-15). */
interface UnusedCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
}

export type ModelCallResult =
  /** The committed result of this exact call: its stored JSON text and digest. */
  | {
      readonly kind: 'accepted';
      readonly callId: string;
      readonly digest: string;
      readonly resultText: string;
    }
  /** Known failure; the call is released or settled. */
  | {
      readonly kind: 'failed';
      readonly reason:
        'work_limit' | 'deadline' | 'model_failure' | 'cancelled' | 'paused';
      /** The proposals of a settled call whose result was not used because it was cancelled. */
      readonly unusedCalls?: readonly UnusedCall[];
    }
  /** Proven unsent and released exactly once; a later run may send it. */
  | { readonly kind: 'released' }
  /** An unknown outcome or an unresolved charge: no failure, zero or success. */
  | { readonly kind: 'held' };

/** A transition was not acknowledged or the database was busy: run again, same call (MEX-20). */
export class ModelCallUnacknowledged extends Error {
  constructor(what: string) {
    super(`model call: ${what} is not acknowledged`);
    this.name = 'ModelCallUnacknowledged';
  }
}

/** The input text could not be stored because the scope is erased; the call is cancelled. */
export class ScopeErased extends Error {
  constructor(scopeId: string) {
    super(`scope ${scopeId} is erased`);
    this.name = 'ScopeErased';
  }
}

/** A call named another text scope than the one its operation is bound to (MEX-3). */
export class ScopeMismatch extends Error {
  constructor(operationId: string) {
    super(`operation ${operationId} has model calls in another scope`);
    this.name = 'ScopeMismatch';
  }
}

export const keyOf = (callId: string, attempt: number): string =>
  `model-call/${callId}/${String(attempt)}`;
export const attemptOf = (reservationKey: string): number =>
  Number(reservationKey.slice(reservationKey.lastIndexOf('/') + 1));

export type Row = typeof modelCall.$inferSelect;

/** The call being run: its dependencies, its input and its row. */
export interface Call {
  readonly deps: ModelCallDeps;
  readonly input: ModelCallInput;
  readonly row: Row;
}
