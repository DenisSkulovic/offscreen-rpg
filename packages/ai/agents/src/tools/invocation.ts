// The invocation contract every bound tool keeps (AGT-47 to AGT-57, AGT-76): input checks before
// the operation, a private per-call effect sink filled before any projection, and the classification
// of what happened into one ToolOutcome. A refusal is trusted only when the effect is known to be none.
import type { JSONValue, Tool } from 'ai';
import type { z } from 'zod';
import { jsonText } from '../canonical-json.js';
import type { ToolOutcome } from '../turn/ports.js';

export type EffectFact =
  | { kind: 'known-no-effect' }
  | { kind: 'known-applied'; receiptRef: string }
  | { kind: 'unresolved'; recoveryRef?: string };
export type ObserveEffect = (fact: EffectFact) => void;

/** The owner's positive proof of a refusal. Trusted only when the sink says known-no-effect (or for reads). */
export class LocalToolRefusal extends Error {
  constructor(
    readonly refusal: 'recoverable' | 'denied' | 'failed',
    readonly code: string,
    readonly detail?: string,
  ) {
    super(code);
    this.name = 'LocalToolRefusal';
  }
}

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

export const UNSAFE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);
const encoder = new TextEncoder();

/** Serialized UTF-8 bytes; throws when the value is not serializable. */
export const byteLength = (value: unknown): number =>
  encoder.encode(jsonText(value) ?? '').length;

function hasUnsafeKey(value: unknown, depth = 0): boolean {
  if (depth > 16) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeKey(item, depth + 1));
  }
  if (value !== null && typeof value === 'object') {
    return Reflect.ownKeys(value).some(
      (key) =>
        typeof key === 'symbol' ||
        UNSAFE_KEYS.has(key) ||
        hasUnsafeKey(Reflect.get(value, key), depth + 1),
    );
  }
  return false;
}

const recoverableOutcome = (code: string, detail?: string): ToolOutcome =>
  detail === undefined
    ? { kind: 'recoverable', code }
    : { kind: 'recoverable', code, detail };

/** A refusal before the operation started: no effect. */
export const recoverable = (
  code: string,
  detail?: string,
): InvocationResult => ({
  outcome: recoverableOutcome(code, detail),
  disposition: { kind: 'known-no-effect' },
});

/** The bounded `path:code` detail of schema validation issues. */
export const issuesDetail = (
  issues: readonly { path: readonly PropertyKey[]; code: string }[],
): string =>
  issues
    .map((issue) => `${issue.path.join('.') || '(root)'}:${issue.code}`)
    .join(',')
    .slice(0, 200);

/** Refusals decided before any validation or operation: cancellation, unsafe keys, size. Undefined means proceed. */
export function prevalidateRaw(
  raw: unknown,
  maxInputBytes: number,
  signal: AbortSignal,
): InvocationResult | undefined {
  if (signal.aborted) {
    return {
      outcome: { kind: 'cancelled', effect: 'none' },
      disposition: { kind: 'known-no-effect' },
    };
  }
  if (hasUnsafeKey(raw)) {
    return recoverable('invalid-input', 'unsafe-key');
  }
  let size: number;
  try {
    size = byteLength(raw);
  } catch {
    return recoverable('invalid-input', 'not-json');
  }
  return size > maxInputBytes ? recoverable('input-too-large') : undefined;
}

/** The private per-call sink: applied is never overwritten and uncertainty is never downgraded. */
class EffectSink {
  private fact: EffectFact | undefined;

  constructor(
    private readonly isWrite: boolean,
    private readonly effectKey: string,
  ) {}

  readonly observe: ObserveEffect = (next) => {
    const current = this.fact?.kind;
    const downgrade =
      next.kind === 'known-no-effect' && current === 'unresolved';
    if (current !== 'known-applied' && !downgrade) {
      this.fact = next;
    }
  };

  /** The effect known from the owner's fact, or by nature for a read; undefined when unproven. */
  known(): 'none' | 'applied' | undefined {
    const kind = this.fact?.kind;
    if (kind === 'known-applied') {
      return 'applied';
    }
    const none =
      kind === 'known-no-effect' || (kind === undefined && !this.isWrite);
    return none ? 'none' : undefined;
  }

  result(outcome: ToolOutcome): InvocationResult {
    return { outcome, disposition: this.fact ?? { kind: 'none-observed' } };
  }

  unknown(): InvocationResult {
    const fact = this.fact;
    const recoveryRef =
      fact?.kind === 'unresolved' && fact.recoveryRef !== undefined
        ? fact.recoveryRef
        : this.effectKey;
    return this.result({ kind: 'unknown', recoveryRef });
  }
}

/** What a thrown error means once the effect is known. */
function thrownOutcome(
  thrown: unknown,
  effect: 'none' | 'applied',
): ToolOutcome {
  if (!(thrown instanceof LocalToolRefusal)) {
    return { kind: 'failed', code: 'operation-error', effect };
  }
  if (effect === 'applied') {
    return { kind: 'failed', code: 'operation-refused-after-effect', effect };
  }
  return thrown.refusal === 'recoverable'
    ? recoverableOutcome(thrown.code, thrown.detail)
    : { kind: thrown.refusal, code: thrown.code, effect: 'none' };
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

/**
 * The post-validation half of every invocation. An unproven effect is `unknown` whatever else
 * happened; a cancelled call never delivers late output; projection never rewrites the effect.
 */
export async function settleInvocation({
  isWrite,
  signal,
  effectKey,
  run,
  project,
}: SettleInput): Promise<InvocationResult> {
  const sink = new EffectSink(isWrite, effectKey);
  let ran: { ok: true; value: unknown } | { ok: false; error: unknown };
  try {
    ran = { ok: true, value: await run(sink.observe) };
  } catch (error) {
    ran = { ok: false, error };
  }
  const effect = sink.known();
  if (effect === undefined) {
    return sink.unknown();
  }
  if (signal.aborted) {
    return sink.result({ kind: 'cancelled', effect });
  }
  if (!ran.ok) {
    return sink.result(thrownOutcome(ran.error, effect));
  }
  const projected = project(ran.value);
  return sink.result(
    projected.ok
      ? { kind: 'ok', output: projected.output }
      : { kind: 'failed', code: 'projection-failed', effect },
  );
}
