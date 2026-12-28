// A host-owned tool bound as a schema-only native definition plus a separate trusted invoke function
// (AGT-47 to AGT-57): exact input validation, then the owner's operation under the shared settlement.
import type { JSONValue } from 'ai';
import type { z } from 'zod';
import {
  issuesDetail,
  prevalidateRaw,
  recoverable,
  UNSAFE_KEYS,
} from './input-check.rules.js';
import { jsonBytes } from '../canonical-json.mapper.js';
import type { InvocationSettlementService } from './invocation-settlement.service.js';
import type {
  InvocationContext,
  InvocationResult,
  LocalToolBinding,
  Projected,
  ObserveEffect,
} from './invocation.types.js';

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

export class LocalTool<
  Input,
  Output extends JSONValue,
> implements LocalToolBinding {
  readonly name: string;
  readonly kind: 'read' | 'write';
  readonly definition: LocalToolBinding['definition'];
  private readonly maxInputBytes: number;
  private readonly maxOutputBytes: number;

  constructor(
    private readonly descriptor: LocalToolDescriptor<Input, Output>,
    private readonly operation: LocalOperation<Input, Output>,
    private readonly settlement: InvocationSettlementService,
  ) {
    const { name, kind, description, inputSchema, outputSchema } = descriptor;
    if (!NAME_PATTERN.test(name) || UNSAFE_KEYS.has(name)) {
      throw new Error(`invalid local tool name: ${name}`);
    }
    if (!this.isStrictObject(inputSchema)) {
      throw new Error(`input schema of ${name} must be a strict object`);
    }
    this.name = name;
    this.kind = kind;
    this.maxInputBytes = descriptor.maxInputBytes ?? DEFAULT_MAX_INPUT_BYTES;
    this.maxOutputBytes = descriptor.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;
    this.definition = Object.freeze({
      description,
      inputSchema,
      outputSchema,
    });
    Object.freeze(this);
  }

  async invoke(
    raw: unknown,
    context: InvocationContext,
  ): Promise<InvocationResult> {
    const refused = prevalidateRaw(raw, this.maxInputBytes, context.signal);
    if (refused !== undefined) {
      return refused;
    }
    const parsed = this.descriptor.inputSchema.safeParse(raw);
    if (!parsed.success) {
      return recoverable('invalid-input', issuesDetail(parsed.error.issues));
    }
    return this.settlement.settle({
      isWrite: this.kind === 'write',
      signal: context.signal,
      effectKey: context.effectKey,
      run: (observe) =>
        this.operation(parsed.data, context.signal, observe, context),
      project: (value) => this.project(value),
    });
  }

  private isStrictObject(schema: z.ZodType): boolean {
    const { def } = schema;
    if (def.type !== 'object') {
      return false;
    }
    const catchall: unknown = Reflect.get(def, 'catchall');
    return (
      catchall instanceof Object &&
      Reflect.get(Reflect.get(catchall, 'def') ?? {}, 'type') === 'never'
    );
  }

  private project(value: unknown): Projected {
    const output = this.descriptor.outputSchema.safeParse(value);
    if (!output.success) {
      return { ok: false };
    }
    const bytes = jsonBytes(output.data);
    if (bytes === undefined) {
      return { ok: false };
    }
    const allowed = this.maxOutputBytes;
    return bytes <= allowed
      ? { ok: true, output: output.data }
      : { ok: false, tooLarge: { bytes, allowed } };
  }
}
