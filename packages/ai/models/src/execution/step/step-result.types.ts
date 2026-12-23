// The structural types of one native step's result, as classification and the outcome read them.
import type { GenerateTextStepEndEvent, ToolSet } from 'ai';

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

export type LaneJson =
  | null
  | boolean
  | number
  | string
  | readonly LaneJson[]
  | { readonly [key: string]: LaneJson };

interface LaneProposalCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: LaneJson;
}

/** The provider-reported token counts of a step, as the agent turn reads them; a count not reported is absent. */
export interface LaneUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/** A step's validated output, or why it has none. */
export type LaneStepObservation<Msg, Obj> =
  | {
      readonly kind: 'answer';
      readonly text?: string;
      readonly object?: Obj;
      readonly responseMessages: readonly Msg[];
      readonly usage?: LaneUsage;
    }
  | {
      readonly kind: 'proposals';
      readonly calls: readonly LaneProposalCall[];
      readonly responseMessages: readonly Msg[];
      readonly usage?: LaneUsage;
    }
  | {
      readonly kind: 'refused' | 'failed' | 'unknown' | 'cancelled';
      readonly code: string;
    };

export type LaneQuantity =
  | { readonly state: 'known'; readonly value: number }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };
export type LaneCost =
  | { readonly state: 'known'; readonly value: string }
  | { readonly state: 'absent' }
  | { readonly state: 'unresolved' };

export interface LaneToolCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: unknown;
  readonly dynamic?: boolean;
  readonly invalid?: boolean;
}
export interface LanePart {
  readonly type: string;
  readonly text?: string;
}

/** Provider-reported token counts. A count the provider did not report is absent, never zero. */
export interface LaneTokens {
  readonly input?: number;
  readonly output?: number;
  /** Input answered from the provider's cache, and output spent reasoning (MOD-41). */
  readonly cachedInput?: number;
  readonly reasoning?: number;
}
interface LaneNativeBase {
  readonly tokens?: LaneTokens;
  readonly quantity: LaneQuantity;
  readonly cost: LaneCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}
export type LaneNativeResult<Msg, Obj> =
  | (LaneNativeBase & {
      readonly kind: 'ok';
      readonly finishReason: string;
      readonly toolCalls: readonly LaneToolCall[];
      readonly content: readonly LanePart[];
      readonly responseMessages: readonly Msg[];
      readonly object?: Obj;
    })
  | (LaneNativeBase & {
      readonly kind: 'error';
      readonly transient: boolean;
      readonly status?: number;
    });

/** What validation made of one native result. `unknown` is an exposure that cannot be classified. */
export type LaneVerdict<Msg, Obj> =
  | {
      readonly kind: 'accepted';
      readonly observation: LaneStepObservation<Msg, Obj>;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'failed' | 'refused';
      readonly code: string;
    }
  | { readonly kind: 'error'; readonly code: string }
  | { readonly kind: 'unknown'; readonly code: string };

export type Cause = 'caller-abort' | 'deadline-exhausted';
export type Sent<Msg, Obj> =
  | { readonly threw: false; readonly native: LaneNativeResult<Msg, Obj> }
  | { readonly threw: true };
