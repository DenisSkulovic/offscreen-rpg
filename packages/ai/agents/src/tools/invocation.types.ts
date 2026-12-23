// The invocation contract every bound tool keeps (AGT-47 to AGT-57, AGT-76).
import type { JSONValue, Tool } from 'ai';
import type { z } from 'zod';
import type { ToolOutcome } from '../ports/ports.types.js';

export type EffectFact =
  | { kind: 'known-no-effect' }
  | { kind: 'known-applied'; receiptRef: string }
  | { kind: 'unresolved'; recoveryRef?: string };
export type ObserveEffect = (fact: EffectFact) => void;

export interface InvocationContext {
  /** Domain effect key; used as the recovery reference when the owner supplies none. */
  effectKey: string;
  signal: AbortSignal;
}

export interface InvocationResult {
  outcome: ToolOutcome;
  /** Private disposition retained independently of the model projection. */
  disposition: EffectFact | { kind: 'none-observed' };
  /** Third-party bindings only: what the code observed, kept by the consumer with the step record. */
  custody?: InvocationCustody;
}

export interface InvocationCustody {
  rawInputSha256: string;
  /** The input after the pinned tool's own schema (native defaults applied); null if it never validated. */
  effectiveInput: unknown;
  toolVersion: string;
  intentSha256: string;
}

export interface LocalToolBinding {
  readonly name: string;
  readonly kind: 'read' | 'write';
  /** Native schema-only definition (no `execute`); the only part that may reach the model. */
  readonly definition: Tool & { inputSchema: z.ZodType };
  invoke(input: unknown, context: InvocationContext): Promise<InvocationResult>;
}

export interface SettleInput {
  isWrite: boolean;
  signal: AbortSignal;
  effectKey: string;
  /** Runs the owner's operation; the owner reports effect facts through `observe`. */
  run: (observe: ObserveEffect) => Promise<unknown>;
  /** Parses and bounds the output after the fact is retained; `ok: false` is a projection failure. */
  project: (value: unknown) => { ok: true; output: JSONValue } | { ok: false };
}

/** Settles one operation into its result; `WorkspaceToolService` does it for every binding. */
export interface InvocationSettlement {
  settle(input: SettleInput): Promise<InvocationResult>;
}
