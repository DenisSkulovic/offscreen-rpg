import type { JSONSchema7 } from '@ai-sdk/provider';
import { jsonSchema, tool, type ToolSet } from 'ai';
import { CancellationScope, isCancellation } from '@temporalio/workflow';
import { z } from 'zod';
import {
  E1_RECIPE_REGISTRY,
  utf8ByteLength,
  type TypedDispatchRead,
} from '../missions/typed-contracts.js';

const READ_TOOL_NAME = 'read_source' as const;
const ID_BYTE_LIMIT = E1_RECIPE_REGISTRY.bounds.readIdBytes;
const ARGS_BYTE_LIMIT = E1_RECIPE_REGISTRY.bounds.toolArgsBytes;
const RESULT_BYTE_LIMIT = E1_RECIPE_REGISTRY.bounds.readResultBytes;

const readArgsShape = E1_RECIPE_REGISTRY.recipes.find(
  (recipe) => recipe.id === 'read-then-result.v1',
)!.tool!;

function stableError(code: string): Error {
  return new Error(code);
}

function cancellationObserved(error?: unknown): boolean {
  const scope = CancellationScope.current();
  return scope.consideredCancelled || (error !== undefined && isCancellation(error));
}

function canonicalArgsBytes(id: string): number | false {
  return utf8ByteLength(JSON.stringify({ id }));
}

export type TypedReadLedger = {
  readonly readCalls: number;
  deny(code: string): void;
  fail(code: string): void;
  reserveRead(): boolean;
  recordRead(): void;
  get deniedCode(): string | undefined;
  get failureCode(): string | undefined;
};

export function validateReadToolInput(value: unknown):
  | { ok: true; value: { id: string } }
  | { ok: false; code: string } {
  const parsed = z.strictObject({ id: z.string() }).safeParse(value);
  if (!parsed.success) return { ok: false, code: 'invalid-tool-input' };
  const { id } = parsed.data;
  if (id.trim().length === 0) return { ok: false, code: 'invalid-tool-input' };
  const idBytes = utf8ByteLength(id);
  if (idBytes === false || idBytes > ID_BYTE_LIMIT) {
    return { ok: false, code: 'invalid-tool-input' };
  }
  const argBytes = canonicalArgsBytes(id);
  if (argBytes === false || argBytes > ARGS_BYTE_LIMIT) {
    return { ok: false, code: 'invalid-tool-input' };
  }
  return { ok: true, value: { id } };
}

/** SDK wrapper for the single allowed static read tool. */
export function createTypedReadTool(
  missionId: string,
  ledger: TypedReadLedger,
  dispatchRead: TypedDispatchRead,
): ToolSet {
  const inputSchema = jsonSchema<{ id: string }>(
    structuredClone(readArgsShape.schema) as unknown as JSONSchema7,
    {
    validate: (value) => {
      const validated = validateReadToolInput(value);
      if (!validated.ok) {
        ledger.deny(validated.code);
        return { success: false, error: stableError(validated.code) };
      }
      return { success: true, value: validated.value };
    },
  });
  return {
    [READ_TOOL_NAME]: tool({
      description: readArgsShape.description,
      strict: readArgsShape.strict,
      inputSchema,
      execute: async (input) => {
        if (cancellationObserved()) throw stableError('cancelled');
        const validated = validateReadToolInput(input);
        if (!validated.ok) {
          ledger.deny(validated.code);
          throw stableError(validated.code);
        }
        if (!ledger.reserveRead()) {
          throw stableError(
            ledger.deniedCode ?? ledger.failureCode ?? 'tool-limit',
          );
        }
        try {
          const raw = dispatchRead({
            missionId,
            toolName: READ_TOOL_NAME,
            input: validated.value,
          });
          const result = await Promise.resolve(raw);
          if (cancellationObserved()) throw stableError('cancelled');
          if (typeof result !== 'string') {
            ledger.fail('tool-failed');
            throw stableError('tool-failed');
          }
          const resultBytes = utf8ByteLength(result);
          if (resultBytes === false || resultBytes > RESULT_BYTE_LIMIT) {
            ledger.fail('tool-failed');
            throw stableError('tool-failed');
          }
          ledger.recordRead();
          return result;
        } catch (error) {
          if (cancellationObserved(error)) throw error;
          if (ledger.deniedCode === undefined && ledger.failureCode === undefined) {
            ledger.fail('tool-failed');
          }
          throw error instanceof Error ? error : stableError('tool-failed');
        }
      },
    }),
  };
}