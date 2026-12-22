// The result of one native step as the invoker reports it: the structural result types, what was observed about
// quantity, cost and cleanup, and the precedence that makes any uncertain exposure unknown (MOD-18).
import type { readResult } from './classify.js';

/** What classification needs to know about the step that was asked. */
export interface StepShape {
  /** No tools were offered. */
  readonly finalOnly: boolean;
  /** The names of the tools that were offered. */
  readonly exposure: readonly string[];
  readonly terminal: 'text' | 'object' | { readonly tool: string };
}

function observedQuantity(q: unknown): q is number {
  return typeof q === 'number' && Number.isSafeInteger(q) && q >= 0;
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

/** Structural match of record section 3.2 `StepObservation`. */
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

export interface LaneNativeRequest<Msg, Tools, Spec> {
  readonly instructions: string;
  readonly messages: readonly Msg[];
  /** `none` and no `tools` key for a final-only step. */
  readonly toolChoice: 'auto' | 'none';
  readonly tools?: Tools;
  readonly output?: Spec;
  readonly abortSignal: AbortSignal;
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

export function isLaneJson(value: unknown, depth = 0): value is LaneJson {
  if (depth > 32) {
    return false;
  }
  if (typeof value === 'number') {
    return Number.isFinite(value);
  }
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return true;
  }
  const children = jsonChildren(value);
  return children?.every((child) => isLaneJson(child, depth + 1)) === true;
}

function jsonChildren(value: unknown): readonly unknown[] | undefined {
  if (Array.isArray(value)) {
    return value as unknown[];
  }
  return isPlainObject(value) ? Object.values(value) : undefined;
}

function isPlainObject(value: unknown): value is object {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

export function sanitizeQuantity(q: unknown): LaneQuantity {
  if (typeof q !== 'object' || q === null || !('state' in q)) {
    return { state: 'unresolved' };
  }
  if (q.state === 'absent') {
    return { state: 'absent' };
  }
  if (q.state === 'known' && 'value' in q && observedQuantity(q.value)) {
    return { state: 'known', value: q.value };
  }
  return { state: 'unresolved' };
}
export function sanitizeCost(c: unknown): LaneCost {
  if (typeof c !== 'object' || c === null || !('state' in c)) {
    return { state: 'unresolved' };
  }
  if (c.state === 'absent') {
    return { state: 'absent' };
  }
  if (c.state === 'known' && 'value' in c && typeof c.value === 'string') {
    return { state: 'known', value: c.value };
  }
  return { state: 'unresolved' };
}

/** What the lane made of one native result. `unknown` is an exposure the lane cannot classify. */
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

export type Obs<Msg, Obj> = LaneStepObservation<Msg, Obj>;
export type Cause = 'caller-abort' | 'deadline-exhausted';
export type Sent<Msg, Obj> =
  | { readonly threw: false; readonly native: LaneNativeResult<Msg, Obj> }
  | { readonly threw: true };

export const stepFailure = (
  kind: 'refused' | 'failed' | 'unknown' | 'cancelled',
  code: string,
): { readonly kind: typeof kind; readonly code: string } => ({ kind, code });

export type Read<Msg, Obj> = ReturnType<typeof readResult<Msg, Obj>>;

/** MOD-18: why the reply's exposure cannot be classified, if it cannot. */
function unknownCode<Msg, Obj>(
  { verdict, quantity, cleanup }: Read<Msg, Obj>,
  uncounted: boolean,
): string | undefined {
  if (verdict.kind === 'unknown') {
    return verdict.code;
  }
  if (quantity.state !== 'known' && !uncounted) {
    return 'quantity-invalid';
  }
  return cleanup === 'unconfirmed' ? 'cleanup-unconfirmed' : undefined;
}

export function outcomeOf<Msg, Obj>(
  read: Read<Msg, Obj>,
  cause: Cause | undefined,
  /** Whether a complete, accepted reply stands without its token count (MOD-18). */
  uncounted = false,
): Obs<Msg, Obj> {
  const { verdict } = read;
  const complete = verdict.kind === 'accepted' && cause === undefined;
  const unclassified = unknownCode(read, complete && uncounted);
  if (unclassified !== undefined) {
    return stepFailure('unknown', unclassified);
  }
  if (cause !== undefined) {
    return stepFailure(
      cause === 'caller-abort' ? 'cancelled' : 'failed',
      cause,
    );
  }
  if (verdict.kind === 'error') {
    return stepFailure('failed', verdict.code);
  }
  if (verdict.kind === 'rejected') {
    return stepFailure(verdict.outcome, verdict.code);
  }
  // An unknown verdict has already returned above.
  return verdict.kind === 'accepted'
    ? verdict.observation
    : stepFailure('unknown', verdict.code);
}

/** An accepted observation with the step's reported token counts (MOD-37); a count not reported is not carried. */
export function withUsage<Msg, Obj>(
  observation: Obs<Msg, Obj>,
  tokens: LaneTokens,
): Obs<Msg, Obj> {
  const { input, output } = tokens;
  if (
    (observation.kind !== 'answer' && observation.kind !== 'proposals') ||
    (input === undefined && output === undefined)
  ) {
    return observation;
  }
  return {
    ...observation,
    usage: {
      ...(input === undefined ? {} : { inputTokens: input }),
      ...(output === undefined ? {} : { outputTokens: output }),
    },
  };
}
