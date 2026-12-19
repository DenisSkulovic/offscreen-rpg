import type { Db } from '@offscreen/db';
import type {
  PreparedWire,
  StepInvoker,
  StepRequest,
} from '@offscreen/models/execution';
import type { storyModelCall } from '../db/tables/records.js';

/*
 * One guarded model call, from its deadline to its settlement, and its recovery (SPG-D01).
 * The call's row is its only state: `recorded` (deadline fixed and exact input stored,
 * nothing reserved), `reserved`, `authorized` (the one send was permitted, so the call
 * may have been sent and is never sent again), `accepted` (the committed result),
 * `settled` (paid, output not accepted), `released` (proven unsent) and `held`.
 */
export const MODEL_CALL_STATES = [
  'recorded',
  'reserved',
  'authorized',
  'accepted',
  'settled',
  'released',
  'held',
] as const;

/** The money and the identities one call runs under; Story Play's own routing is the caller's. */
export interface ModelCallInput {
  readonly storyId: string;
  readonly attemptId: string;
  /** 1-based position of the call in its attempt. */
  readonly ordinal: number;
  readonly operationId: string;
  /** The execution the operation is bound to. */
  readonly executorRef: string;
  readonly route: {
    readonly source: string;
    readonly provider: string;
    readonly item: string;
  };
  /** The exact input to record before it is sent. */
  readonly inputText: string;
  /** The cutoff; only the first call of an ordinal fixes it, a replay keeps the stored one. */
  readonly deadline: Date;
  readonly request: StepRequest;
  /** The amount to reserve for the exact wire, in microusd. */
  readonly quote: (wire: PreparedWire) => bigint;
}

export interface ModelCallDeps {
  readonly db: Db;
  readonly invoker: Pick<StepInvoker, 'prepareWire' | 'invoke'>;
  readonly clock: () => Date;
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
        'work_limit' | 'deadline' | 'model_failure' | 'cancelled';
    }
  /** Proven unsent and released exactly once; a later run may send it. */
  | { readonly kind: 'released' }
  /** An unknown outcome or an unresolved charge: no failure, zero or success (SP-172). */
  | { readonly kind: 'held' };

/** A transition was not acknowledged or the database was busy: run again, same call. */
export class ModelCallUnacknowledged extends Error {
  constructor(what: string) {
    super(`model call: ${what} is not acknowledged`);
    this.name = 'ModelCallUnacknowledged';
  }
}

export const keyOf = (input: ModelCallInput, attempt: number): string =>
  `story-play/${input.attemptId}/${String(input.ordinal)}/${String(attempt)}`;
export const attemptOf = (reservationKey: string): number =>
  Number(reservationKey.slice(reservationKey.lastIndexOf('/') + 1));

export type Row = typeof storyModelCall.$inferSelect;

/** The call being run: its dependencies, its input and its row. */
export interface Call {
  readonly deps: ModelCallDeps;
  readonly input: ModelCallInput;
  readonly row: Row;
}
