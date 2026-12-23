// What one step is asked, what its ports are and what it answers (CONTRACT, Wire and Invocation).
import type { ModelMessage, OutputInterface, ToolSet } from 'ai';
import type { PreviewHandoff } from './preview-handoff.state.js';
import type { LaneStepObservation } from './step-result.types.js';

export interface StepRequest {
  readonly instructions: string;
  readonly messages: readonly ModelMessage[];
  /** `none` and no `tools` key for a final-only step. */
  readonly toolChoice: 'auto' | 'none';
  readonly tools?: ToolSet;
  readonly output?: OutputInterface;
  readonly abortSignal: AbortSignal;
  /** The output cap the price quote was made for; sent to the provider so the quote binds it. */
  readonly maxOutputTokens: number;
}

/** The SDK's own streaming timeouts; the overall deadline stays with the step's abort signal. */
export interface StepTimeout {
  readonly firstChunkMs?: number;
  readonly chunkMs?: number;
}

export interface InvokeContext {
  /** The step's absolute deadline, epoch milliseconds. */
  readonly deadlineAt: number;
  /** Synchronous permit port: the exact request bytes; anything but `true` sends nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Called once with the provider effect id, as soon as it is seen. Never awaited. */
  readonly onEffectId?: (id: string) => void | Promise<void>;
  /** Best-effort preview of the text. Never awaited; `false` or a rejection turns preview off. */
  readonly preview?: (text: string) => Promise<unknown>;
}

/** The ports of the one native call of a step. */
export interface StepContext {
  /** Synchronous permit port: the exact request bytes; `false` sends nothing. */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Fire-and-forget effect id sink for the header or `response-metadata` id. */
  /** May be called more than once (header id, then response-metadata id), possibly with the same id: the port must be idempotent. */
  readonly onEffectId: (id: string) => void | Promise<void>;
  /** Optional best-effort preview handoff; never affects the step. */
  readonly preview?: Pick<PreviewHandoff<string>, 'offer'>;
}

export interface StepTokens {
  readonly input?: number;
  readonly output?: number;
  readonly cachedInput?: number;
  readonly reasoning?: number;
}

/**
 * What the reply itself stated about the step, whether or not its output validated (MOD-21, MOD-36). `effectIds`
 * are the first effect id and, if the stream named a different one, that one too; `usage` is the stream's token
 * counts. None of it creates financial authority.
 */
export interface StepEvidence {
  readonly effectIds: readonly string[];
  readonly usage: StepTokens;
  /** The supplier's stated cost, as text. */
  readonly cost?: string;
  /** The HTTP status of a refused or failed response. */
  readonly status?: number;
  /** Why the provider stopped, as it named it (MOD-41). */
  readonly finishReason?: string;
}

export interface StepOutcome {
  /** The validated output (an answer or proposals), or why the step has none. */
  readonly result: LaneStepObservation<ModelMessage, unknown>;
  /** False only when the request was proven unsent: the permit was never asked, or refused. */
  readonly possiblySent: boolean;
  /** Present exactly when the step was possibly sent. */
  readonly evidence?: StepEvidence;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}

export interface PreparedWire {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly size: number;
}
