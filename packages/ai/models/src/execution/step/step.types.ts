import type { ModelMessage, OutputInterface, ToolSet } from 'ai';

import type { StepObservation } from './step-result.types.js';
import type { WireSettings } from './wire-inputs.schema.js';

export interface StepRequest {
  readonly instructions: string;
  readonly messages: readonly ModelMessage[];
  /** The tools offered; a final-only step has no such key (MOD-50, MOD-97). */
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
  /** Synchronous permit port: the exact request bytes; anything but `true` sends nothing (MOD-3, MOD-43). */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Called once with the provider effect id, as soon as it is seen (MOD-20, MOD-119). Never awaited. */
  readonly onEffectId?: (id: string) => void | Promise<void>;
  /** Best-effort preview of the reply's text and tool-call inputs (MOD-32). Never awaited; `false` or a rejection turns preview off. */
  readonly preview?: (text: string) => Promise<unknown>;
}

/** The ports of the one native call of a step. */
export interface StepContext {
  /** Synchronous permit port: the exact request bytes; anything but `true` sends nothing (MOD-43). */
  readonly consume: (bytes: Uint8Array) => boolean;
  /** Effect id sink for the header id; may be called with an id already seen. Never awaited, must not throw. */
  readonly onEffectId: (id: string) => void | Promise<void>;
}

export interface StepTokens {
  readonly input?: number;
  readonly output?: number;
  readonly cachedInput?: number;
  readonly reasoning?: number;
}

/**
 * What the reply itself stated about the step, whether or not its output validated (MOD-21). None of it
 * creates financial authority (MOD-35).
 */
export interface StepEvidence {
  /** The first effect id and, if the stream named a different one, that one too (MOD-21, MOD-120). */
  readonly effectIds: readonly string[];
  readonly usage: StepTokens;
  /** The supplier's stated cost, as text (MOD-88). */
  readonly cost?: string;
  /** The HTTP status of a refused or failed response (MOD-121). */
  readonly status?: number;
  /** Why the provider stopped, as it named it (MOD-123, MOD-176). */
  readonly finishReason?: string;
}

export interface StepOutcome {
  /** The validated output (an answer or proposals), or why the step has none. */
  readonly result: StepObservation;
  /** False only when the request was proven unsent: the permit was never asked, or refused (MOD-17). */
  readonly possiblySent: boolean;
  /** Present exactly when the step was possibly sent. */
  readonly evidence?: StepEvidence;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}

/** What the bytes of a request were sent with, without any instruction or message. */
export interface WireInputs {
  readonly model: string;
  /** In the order sent; empty for a step without tools. */
  readonly tools: readonly {
    readonly name: string;
    readonly digest: string;
  }[];
  /** The digest of the output specification, where there is one (MOD-192). */
  readonly output?: string;
  readonly settings: WireSettings;
}

export interface PreparedWire {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly size: number;
  readonly inputs: WireInputs;
}
