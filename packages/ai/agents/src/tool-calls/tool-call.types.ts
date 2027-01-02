import type {
  InvocationResult,
  LocalToolBinding,
} from '../tools/invocation.types.js';
import type { ToolOutcome } from '../ports/ports.types.js';
import type { Tx } from '@offscreen/db';
import type { agentToolCall } from '../db/tables/agent-tool-call.table.js';

/** One turn in its scope; the effect keys of its calls are built from its id (AGT-166). */
export interface TurnRef {
  readonly scopeId: string;
  readonly turnId: string;
}

/** The record of one call, as it is stored. */
export type RecordedCall = typeof agentToolCall.$inferSelect;

/** What a recorded call came to, without its result (AGT-201). */
export interface CallSummary {
  readonly effectKey: string;
  readonly tool: string;
  readonly state: string;
  readonly recordedAt: string;
  /** This and the two after it are there only where a result is kept. */
  readonly outcome?: 'ok' | 'recoverable';
  readonly code?: string;
  readonly resultSize?: number;
}

/** A call whose change is committed by who runs it. */
export interface AppliedCall {
  readonly effectKey: string;
  readonly tool: string;
  readonly inputDigest: string;
}

/** A call that was proposed and never ran. */
export interface NeverRunCall {
  readonly effectKey: string;
  readonly tool: string;
  /** Only its digest is kept. */
  readonly input?: unknown;
}

/** What a permitted call is answered with. */
export interface RunGiven {
  /** The record found before the caller decided that the call may run. */
  readonly recorded: RecordedCall | undefined;
  /** The call's tool; none where the turn does not have it. */
  readonly binding: LocalToolBinding | undefined;
  readonly signal: AbortSignal;
  /** The permission to go on was taken away, so a cancelled copy is recorded. */
  readonly withdrawn: boolean;
}

/** What a tool that ran to an end came to. */
export interface CallDone {
  readonly kind: LocalToolBinding['kind'];
  readonly result: InvocationResult;
}

/** What one copy of a call answers. */
export interface CallAnswer {
  readonly outcome: ToolOutcome;
  /** Nothing is recorded of this copy, so it is to run again (AGT-171). */
  readonly toRunAgain?: boolean;
  /** What the tool of such a copy threw. */
  readonly cause?: unknown;
}

/** All that the consumer of the record supplies. */
export interface ToolCallScopes {
  /** Serializes on the scope until the transaction ends. */
  lock(tx: Tx, scopeId: string): Promise<void>;
  /** A call is recorded and committed. */
  callRecorded(scopeId: string): Promise<void>;
}
