// The structural types of one native step's result, as classification and the outcome read them.
import type { GenerateTextStepEndEvent, ModelMessage, ToolSet } from 'ai';

/** The SDK's one completed step, as the provider client hands it over. */
export type CompletedStep = GenerateTextStepEndEvent<
  ToolSet,
  Record<string, unknown>
>;

/** What classification needs to know about the step that was asked. */
export interface StepShape {
  /** No tools were offered. */
  readonly finalOnly: boolean;
  readonly terminal: 'text' | 'object';
}

export type PlainJson =
  | null
  | boolean
  | number
  | string
  | readonly PlainJson[]
  | { readonly [key: string]: PlainJson };

interface ProposalCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: PlainJson;
}

/** The provider-reported token counts of a step, as the agent turn reads them; a count not reported is absent. */
export interface StepUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/** A step's validated output, or why it has none. */
export type StepObservation =
  | {
      readonly kind: 'answer';
      readonly text?: string;
      readonly object?: unknown;
      readonly responseMessages: readonly ModelMessage[];
      readonly usage?: StepUsage;
    }
  | {
      readonly kind: 'proposals';
      readonly calls: readonly ProposalCall[];
      readonly responseMessages: readonly ModelMessage[];
      readonly usage?: StepUsage;
    }
  | {
      readonly kind: 'refused' | 'failed' | 'unknown' | 'cancelled';
      readonly code: string;
    };

export type NativeQuantity =
  | { readonly state: 'known'; readonly value: number }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };
export type NativeCost =
  | { readonly state: 'known'; readonly value: string }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };

export interface NativeToolCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly dynamic?: boolean;
  readonly invalid?: boolean;
}
export interface NativePart {
  readonly type: string;
  readonly text?: string;
}

/** Provider-reported token counts. A count the provider did not report is absent, never zero. */
export interface NativeTokens {
  readonly input?: number;
  readonly output?: number;
  /** Input answered from the provider's cache, and output spent reasoning (MOD-41). */
  readonly cachedInput?: number;
  readonly reasoning?: number;
}
interface NativeBase {
  readonly tokens?: NativeTokens;
  readonly quantity: NativeQuantity;
  readonly cost: NativeCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}
export type NativeResult =
  | (NativeBase & {
      readonly kind: 'ok';
      readonly finishReason: string;
      readonly toolCalls: readonly NativeToolCall[];
      readonly content: readonly NativePart[];
      readonly responseMessages: readonly ModelMessage[];
      readonly object?: unknown;
    })
  | (NativeBase & {
      readonly kind: 'error';
      readonly transient: boolean;
      readonly status?: number;
    });

/** What validation made of one native result. `unknown` is an exposure that cannot be classified. */
export type StepVerdict =
  | {
      readonly kind: 'accepted';
      readonly observation: StepObservation;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'failed' | 'refused';
      readonly code: string;
    }
  | { readonly kind: 'error'; readonly code: string }
  | { readonly kind: 'unknown'; readonly code: string };

export type Cause = 'caller-abort' | 'deadline-exhausted';
export type Sent =
  | { readonly threw: false; readonly native: NativeResult }
  | { readonly threw: true };
