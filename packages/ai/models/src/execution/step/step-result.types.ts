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

export interface ProposalCall {
  readonly toolCallId: string;
  readonly toolName: string;
  readonly input: PlainJson;
}

/** The provider-reported token counts of a step, as the agent turn reads them; a count not reported is absent. */
export interface StepUsage {
  readonly inputTokens?: number;
  readonly outputTokens?: number;
}

/** Why a response may not continue the step (MOD-15, MOD-108, MOD-109). */
export type ContinuationProblem =
  'unsupported_response' | 'unsupported_continuation_state';

/** Why a reply is no acceptable answer or set of proposals. */
export type RejectionCode =
  | ContinuationProblem
  | 'unsupported_content'
  | 'calls_on_stop'
  | 'empty_answer'
  | 'unexpected_finish'
  | 'object_missing'
  | 'invalid_call'
  | 'invalid_input'
  | 'duplicate_call_id'
  | 'no_tool_calls'
  | 'response_mismatch';

/** A native call whose send cannot be judged (MOD-115). */
export type UnresolvedCode =
  'native_threw' | 'native_hung' | 'native_malformed';

/** Why the supplier refused the account that pays for a call (MOD-188). */
export type AccountRefusal =
  'key_rejected' | 'in_flight_budget' | 'credit_short';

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
      readonly kind: 'refused';
      readonly code:
        | 'permit_refused'
        | 'not_sent'
        | 'deadline_exhausted'
        | 'final_only_proposal';
    }
  | {
      readonly kind: 'refused';
      readonly code: 'account_refused';
      readonly reason: AccountRefusal;
    }
  | { readonly kind: 'cancelled'; readonly code: 'caller_abort' }
  | {
      readonly kind: 'failed';
      readonly code:
        'deadline_exhausted' | 'transient' | 'native_error' | RejectionCode;
    }
  | {
      readonly kind: 'unknown';
      readonly code:
        UnresolvedCode | 'cleanup_unconfirmed' | 'quantity_invalid';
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

/** Provider-reported token counts. A count the provider did not report is absent, never zero (MOD-117). */
export interface NativeTokens {
  readonly input?: number;
  readonly output?: number;
  /** Input answered from the provider's cache, and output spent reasoning (MOD-41). */
  readonly cachedInput?: number;
  readonly reasoning?: number;
}
export type NativeResult =
  | (NativeBase & {
      readonly kind: 'ok';
      /** Undefined when the provider stated none. */
      readonly finishReason: string | undefined;
      /** The adapter's calls are not those the provider sent (MOD-175). */
      readonly hasOtherCalls?: boolean;
      readonly toolCalls: readonly NativeToolCall[];
      readonly content: readonly NativePart[];
      readonly responseMessages: readonly ModelMessage[];
      readonly object?: unknown;
    })
  | (NativeBase & {
      readonly kind: 'error';
      readonly transient: boolean;
      /** Only where the reply had arrived before the failure. */
      readonly finishReason?: string | undefined;
      readonly status?: number;
      readonly accountRefusal?: AccountRefusal;
    });

/** What validation made of one native result. `unknown` is an exposure that cannot be classified. */
export type StepVerdict =
  | {
      readonly kind: 'accepted';
      readonly observation: Extract<
        StepObservation,
        { readonly kind: 'answer' | 'proposals' }
      >;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'failed';
      readonly code: RejectionCode;
    }
  | {
      readonly kind: 'rejected';
      readonly outcome: 'refused';
      readonly code: 'final_only_proposal';
    }
  | {
      readonly kind: 'error';
      readonly code: 'transient' | 'native_error';
      readonly accountRefusal?: AccountRefusal | undefined;
    }
  | { readonly kind: 'unknown'; readonly code: UnresolvedCode };

/** A verdict with what was observed beside it. */
export interface ReadResult {
  readonly verdict: StepVerdict;
  readonly quantity: NativeQuantity;
  readonly cost: NativeCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}

/** Why a step must stop. */
export type Cause = 'caller_abort' | 'deadline_exhausted';
export type Sent =
  | { readonly threw: false; readonly native: NativeResult }
  | { readonly threw: true };

interface NativeBase {
  readonly tokens?: NativeTokens;
  readonly quantity: NativeQuantity;
  readonly cost: NativeCost;
  readonly cleanup: 'confirmed' | 'unconfirmed';
}
