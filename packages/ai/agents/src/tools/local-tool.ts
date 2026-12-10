// A host-owned tool bound as a schema-only native definition plus a separate trusted invoke function
// (AGT-47 to AGT-57): exact input validation, then the owner's operation under the shared settlement.
import { tool, type JSONValue, type Tool } from 'ai';
import type { z } from 'zod';
import {
  byteLength,
  issuesDetail,
  prevalidateRaw,
  recoverable,
  settleInvocation,
  UNSAFE_KEYS,
  type InvocationContext,
  type InvocationResult,
  type LocalToolBinding,
  type ObserveEffect,
} from './invocation.js';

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

const DEFAULT_MAX_INPUT_BYTES = 1024;
const DEFAULT_MAX_OUTPUT_BYTES = 4096;
const NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;

function isStrictObject(schema: z.ZodType): boolean {
  const def = (
    schema as unknown as {
      def?: { type?: string; catchall?: { def?: { type?: string } } };
    }
  ).def;
  return def?.type === 'object' && def.catchall?.def?.type === 'never';
}

export function bindLocalTool<Input, Output extends JSONValue>(
  descriptor: LocalToolDescriptor<Input, Output>,
  operation: LocalOperation<Input, Output>,
): LocalToolBinding {
  const { name, kind, inputSchema, outputSchema } = descriptor;
  if (!NAME_PATTERN.test(name) || UNSAFE_KEYS.has(name)) {
    throw new Error(`invalid local tool name: ${name}`);
  }
  if (!isStrictObject(inputSchema)) {
    throw new Error(`input schema of ${name} must be a strict object`);
  }
  const maxInputBytes = descriptor.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
  const maxOutputBytes = descriptor.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
  const definition = Object.freeze(
    tool({
      description: descriptor.description,
      inputSchema: inputSchema as z.ZodType<unknown>,
      outputSchema: outputSchema as z.ZodType<JSONValue>,
    } as never),
  ) as unknown as Tool;

  async function invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const refused = prevalidateRaw(raw, maxInputBytes, context.signal);
    if (refused !== undefined) {
      return refused;
    }
    const parsed = inputSchema.safeParse(raw);
    if (!parsed.success) {
      return recoverable('invalid-input', issuesDetail(parsed.error.issues));
    }
    return settleInvocation({
      isWrite: kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: (observe) =>
        operation(parsed.data, context.signal, observe, context),
      project: (value) => {
        const output = outputSchema.safeParse(value);
        return output.success && byteLength(output.data) <= maxOutputBytes
          ? { ok: true, output: output.data }
          : { ok: false };
      },
    });
  }

  return Object.freeze({ name, kind, definition, invoke });
}
