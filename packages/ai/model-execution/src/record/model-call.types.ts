import type { Tx } from '@offscreen/db';
import type {
  InvokeContext,
  PreparedWire,
  StepInvocationService,
  StepOutcome,
  StepRequest,
  StepTokens,
  UnitPrices,
} from '@offscreen/models/execution';
import type { PreparedText } from '@offscreen/text-versioning/store';
import type { Outcome } from '@offscreen/usage/composition';
import type { modelCall } from '../db/tables/index.js';
import type { CallTraceState } from './call-trace.state.js';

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
   * reads, makes no Usage call and returns false when its subject no longer exists (MEX-6, MEX-105, MEX-190).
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
  /**
   * The consumer's names for the instructions of the call and the identity of each: a revision or a
   * digest, never a text (MEX-221). At least one (MEX-223).
   */
  readonly instructionIds: Readonly<Record<string, string>>;
  /** The digest of the sentences that the call's turn can write, where it belongs to one (MEX-221). */
  readonly turnWording?: string;
  /** The cutoff; only the first run of a call fixes it, a replay keeps the stored one (MEX-2, MEX-61). */
  readonly deadline: Date;
  readonly request: StepRequest;
  /** The amount to reserve for the exact wire, in microusd. */
  readonly quote: (wire: PreparedWire) => bigint;
  /** The route's prices, at which a reply without a usable cost is rated (MEX-13). */
  readonly prices: UnitPrices;
  /** Offered the reply's text as it arrives; it changes nothing else (MEX-58, MEX-83). */
  readonly preview?: InvokeContext['preview'];
}

/** What a call was sent with, without any text: stored with it and compared before it is sent (MEX-206). */
export type RecordedInputs = PreparedWire['inputs'] & {
  readonly instructions: Readonly<Record<string, string>>;
};

/** How a step is prepared and sent: the model's invocation service for the route. */
export type StepInvoker = Pick<StepInvocationService, 'prepareWire' | 'invoke'>;

/** A tool call a cancelled step proposed and the consumer must now record as never invoked (MEX-72). */
interface UnusedCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
}

export type ModelCallResult =
  /** The committed result of this exact call: its stored JSON text. */
  | { readonly kind: 'accepted'; readonly resultText: string }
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

export type Row = typeof modelCall.$inferSelect;

/** What a recorded call came to, without any text (MEX-224). */
export interface CallSummary {
  readonly ordinal: number;
  readonly state: Row['state'];
  readonly try: number;
  readonly recordedAt: string;
  readonly usageAttemptId: string | null;
  /** The counts that the reply stated; empty where it stated none or is not known. */
  readonly tokens: StepTokens;
  readonly stopReason?: string;
  /** Settled from Usage's record, so nothing is known of its reply. */
  readonly settledFromRecord: boolean;
  /** What it records of what it was sent with, as stored (MEX-221, MEX-222). */
  readonly inputs?: unknown;
}

/** The call being run: how it is sent, its input, its row and the trace that reports it (MEX-53). */
export interface Call {
  readonly invoker: StepInvoker;
  readonly input: ModelCallInput;
  readonly row: Row;
  readonly trace: CallTraceState;
}

/** A call reserved and authorized, with what allows its one send. */
export interface AuthorizedCall extends Call {
  readonly usageAttemptId: string;
  readonly wire: PreparedWire;
}

/** What was sent and what its reply costs. */
export interface SentCall {
  readonly outcome: StepOutcome;
  readonly charge: Outcome;
  readonly cancelled: boolean;
}

/** What the settlement transaction made of a sent call. */
export interface Closed {
  readonly kind:
    'accepted' | 'settled' | 'stopped' | 'changed' | 'usage-refused';
}

/** What settles a sent call and closes its row. */
export interface Closing {
  readonly charge: Outcome;
  readonly evidence: NonNullable<Row['evidence']>;
  /** The result to keep, encoded before the lock; none when it may not be kept. */
  readonly prepared: PreparedText | undefined;
}
