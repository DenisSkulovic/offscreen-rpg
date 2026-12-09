// Node-side TOOL binding: a schema-only native definition plus a separate trusted invoke function.
// The invoke function validates exact input, runs the owner's operation, records the owner's effect
// fact in a private per-call sink BEFORE any projection, and classifies the result into ToolOutcome.
import { tool, type Tool } from 'ai';
import type { JSONValue } from 'ai';
import type { z } from 'zod';
import type { ToolOutcome } from '../turn/ports.js';

export type EffectFact =
  | { kind: 'known-no-effect' }
  | { kind: 'known-applied'; receiptRef: string }
  | { kind: 'unresolved'; recoveryRef?: string };
export type ObserveEffect = (fact: EffectFact) => void;

export type LocalOperation<Input, Output> = (
  input: Input,
  signal: AbortSignal,
  observe: ObserveEffect,
  context?: InvocationContext,
) => Promise<Output>;

export interface LocalToolDescriptor<Input, Output> {
  /** ASCII finite versioned name, e.g. `replace_label_v1`. */
  name: string;
  description: string;
  /** `read` has no effect by nature; `write` needs an owner effect fact for every non-success class. */
  kind: 'read' | 'write';
  /** Must be a strict object (`z.strictObject`): no transforms, defaults or coercion. */
  inputSchema: z.ZodType<Input>;
  outputSchema: z.ZodType<Output>;
  maxInputBytes?: number;
  maxOutputBytes?: number;
}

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
  readonly definition: Tool;
  invoke(input: unknown, context: InvocationContext): Promise<InvocationResult>;
  /** Same as `invoke` for raw JSON text: also refuses duplicate and prototype keys. */
  invokeText(
    text: string,
    context: InvocationContext,
  ): Promise<InvocationResult>;
}

const DEFAULT_MAX_INPUT_BYTES = 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 4096;
const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const UNSAFE_KEYS: ReadonlySet<string> = new Set([
  '__proto__',
  'prototype',
  'constructor',
]);
const encoder = new TextEncoder();

const byteLength = (value: unknown): number =>
  encoder.encode(JSON.stringify(value) ?? '').length;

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
        hasUnsafeKey((value as Record<string, unknown>)[key], depth + 1),
    );
  }
  return false;
}

/** Throws on a duplicate object key anywhere in valid JSON text (JSON.parse silently keeps the last). */
function assertNoDuplicateKeys(text: string): void {
  let index = 0;
  const skip = (): void => {
    while (index < text.length && ' \t\r\n'.includes(text[index] as string)) {
      index += 1;
    }
  };
  const readString = (): string => {
    const start = index;
    index += 1;
    while (index < text.length && text[index] !== '"') {
      index += text[index] === '\\' ? 2 : 1;
    }
    index += 1;
    return JSON.parse(text.slice(start, index)) as string;
  };
  const readValue = (): void => {
    skip();
    const ch = text[index];
    if (ch === '{') {
      index += 1;
      const seen = new Set<string>();
      skip();
      if (text[index] === '}') {
        index += 1;
        return;
      }
      for (;;) {
        skip();
        const key = readString();
        if (seen.has(key)) {
          throw new Error('duplicate-key');
        }
        seen.add(key);
        skip();
        index += 1; // ':'
        readValue();
        skip();
        if (text[index] === ',') {
          index += 1;
          continue;
        }
        index += 1; // '}'
        return;
      }
    }
    if (ch === '[') {
      index += 1;
      skip();
      if (text[index] === ']') {
        index += 1;
        return;
      }
      for (;;) {
        readValue();
        skip();
        if (text[index] === ',') {
          index += 1;
          continue;
        }
        index += 1; // ']'
        return;
      }
    }
    if (ch === '"') {
      readString();
      return;
    }
    while (
      index < text.length &&
      !',]} \t\r\n'.includes(text[index] as string)
    ) {
      index += 1;
    }
  };
  readValue();
}

function isStrictObject(schema: z.ZodType): boolean {
  const def = (
    schema as unknown as {
      def?: { type?: string; catchall?: { def?: { type?: string } } };
    }
  ).def;
  return def?.type === 'object' && def.catchall?.def?.type === 'never';
}

const recoverable = (code: string, detail?: string): InvocationResult => ({
  outcome:
    detail === undefined
      ? { kind: 'recoverable', code }
      : { kind: 'recoverable', code, detail },
  disposition: { kind: 'known-no-effect' },
});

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
  if (size > maxInputBytes) {
    return recoverable('input-too-large');
  }
  return undefined;
}

/** Text bound (2x the input bound), duplicate-key refusal and JSON parse. */
export function parseJsonText(
  text: string,
  maxInputBytes: number,
): { value: unknown } | { refusal: InvocationResult } {
  if (encoder.encode(text).length > maxInputBytes * 2) {
    return { refusal: recoverable('input-too-large') };
  }
  try {
    assertNoDuplicateKeys(text);
    return { value: JSON.parse(text) as unknown };
  } catch (error) {
    return {
      refusal: recoverable(
        'invalid-input',
        error instanceof Error && error.message === 'duplicate-key'
          ? 'duplicate-key'
          : 'not-json',
      ),
    };
  }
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

/** The post-validation half: private effect-fact sink, known-effect rule, cancellation, refusal mapping, projection. */
export async function settleInvocation(
  input: SettleInput,
): Promise<InvocationResult> {
  const { isWrite, signal, effectKey, run, project } = input;
  // Private per-call sink: owner facts are retained before output parsing or projection.
  let fact: EffectFact | undefined;
  const observe: ObserveEffect = (next) => {
    if (fact?.kind === 'known-applied') {
      return;
    } // applied is never overwritten
    if (next.kind === 'known-no-effect' && fact?.kind === 'unresolved') {
      return;
    } // never downgrade uncertainty
    fact = next;
  };
  const dispositionOf = (): InvocationResult['disposition'] =>
    fact ?? { kind: 'none-observed' };
  const recoveryRef = (): string =>
    fact?.kind === 'unresolved' && fact.recoveryRef !== undefined
      ? fact.recoveryRef
      : effectKey;
  // The effect is known only from the owner's fact, or by nature for reads.
  const knownEffect = (): 'none' | 'applied' | undefined => {
    if (fact?.kind === 'known-applied') {
      return 'applied';
    }
    if (fact?.kind === 'known-no-effect') {
      return 'none';
    }
    if (fact === undefined && !isWrite) {
      return 'none';
    }
    return undefined; // unresolved, or a write with no owner fact
  };
  const unknown = (): InvocationResult => ({
    outcome: { kind: 'unknown', recoveryRef: recoveryRef() },
    disposition: dispositionOf(),
  });
  const classified = (outcome: ToolOutcome): InvocationResult => ({
    outcome,
    disposition: dispositionOf(),
  });

  let value: unknown;
  let thrown: unknown;
  let threw = false;
  try {
    value = await run(observe);
  } catch (error) {
    threw = true;
    thrown = error;
  }

  const effect = knownEffect();
  if (signal.aborted) {
    // Never deliver late bytes; report the known effect after cancellation.
    return effect === undefined
      ? unknown()
      : classified({ kind: 'cancelled', effect });
  }
  if (threw) {
    if (thrown instanceof LocalToolRefusal) {
      if (effect === 'applied') {
        return classified({
          kind: 'failed',
          code: 'operation-refused-after-effect',
          effect,
        });
      }
      if (effect === undefined) {
        return unknown();
      } // unproven refusal is never no-effect
      if (thrown.refusal === 'recoverable') {
        return classified(
          thrown.detail === undefined
            ? { kind: 'recoverable', code: thrown.code }
            : { kind: 'recoverable', code: thrown.code, detail: thrown.detail },
        );
      }
      return classified({
        kind: thrown.refusal,
        code: thrown.code,
        effect: 'none',
      });
    }
    if (effect === undefined) {
      return unknown();
    } // unknown error is never known no-effect
    return classified({ kind: 'failed', code: 'operation-error', effect });
  }

  // Projection happens only after the fact is retained; a failure never rewrites the effect.
  const projected = project(value);
  if (!projected.ok) {
    return effect === undefined
      ? unknown()
      : classified({ kind: 'failed', code: 'projection-failed', effect });
  }
  if (effect === undefined) {
    return unknown();
  } // a write that returned without an owner fact
  return classified({ kind: 'ok', output: projected.output });
}

export function bindLocalTool<Input, Output extends JSONValue>(
  descriptor: LocalToolDescriptor<Input, Output>,
  operation: LocalOperation<Input, Output>,
): LocalToolBinding {
  if (!NAME_PATTERN.test(descriptor.name) || UNSAFE_KEYS.has(descriptor.name)) {
    throw new Error(`invalid local tool name: ${descriptor.name}`);
  }
  if (!isStrictObject(descriptor.inputSchema)) {
    throw new Error(
      `input schema of ${descriptor.name} must be a strict object`,
    );
  }
  const maxInputBytes = descriptor.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const maxOutputBytes = descriptor.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const isWrite = descriptor.kind === 'write';

  const definition = Object.freeze(
    tool({
      description: descriptor.description,
      inputSchema: descriptor.inputSchema as z.ZodType<unknown>,
      outputSchema: descriptor.outputSchema as z.ZodType<JSONValue>,
    } as never),
  ) as unknown as Tool;

  async function invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    // 1. Refusals before the operation: nothing started, so no effect.
    const refused = prevalidateRaw(raw, maxInputBytes, context.signal);
    if (refused !== undefined) {
      return refused;
    }
    const parsed = descriptor.inputSchema.safeParse(raw);
    if (!parsed.success) {
      const detail = parsed.error.issues
        .map((issue) => `${issue.path.join('.') || '(root)'}:${issue.code}`)
        .join(',')
        .slice(0, 200);
      return recoverable('invalid-input', detail);
    }
    return settleInvocation({
      isWrite,
      signal: context.signal,
      effectKey: context.effectKey,
      run: (observe) =>
        operation(parsed.data, context.signal, observe, context),
      project: (value) => {
        const output = descriptor.outputSchema.safeParse(value);
        return output.success && byteLength(output.data) <= maxOutputBytes
          ? { ok: true, output: output.data }
          : { ok: false };
      },
    });
  }

  async function invokeText(
    text: string,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const parsed = parseJsonText(text, maxInputBytes);
    return 'refusal' in parsed ? parsed.refusal : invoke(parsed.value, context);
  }

  return Object.freeze({
    name: descriptor.name,
    kind: descriptor.kind,
    definition,
    invoke,
    invokeText,
  });
}

/** Own-key lookup over a frozen finite set of bindings; rejects duplicates and unsafe names at build. */
export function createLocalToolInvoker(bindings: readonly LocalToolBinding[]) {
  const byName = new Map<string, LocalToolBinding>();
  for (const binding of bindings) {
    if (byName.has(binding.name)) {
      throw new Error(`duplicate local tool: ${binding.name}`);
    }
    byName.set(binding.name, binding);
  }
  return Object.freeze({
    definitions: Object.freeze(
      Object.fromEntries(bindings.map((b) => [b.name, b.definition])),
    ) as Record<string, Tool>,
    async invoke(
      name: string,
      input: unknown,
      context: InvocationContext,
    ): Promise<InvocationResult> {
      const binding = byName.get(name);
      if (binding === undefined) {
        return recoverable('unknown-tool');
      }
      return binding.invoke(input, context);
    },
  });
}
