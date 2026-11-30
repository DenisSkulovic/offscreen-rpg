import type { JSONSchema7 } from '@ai-sdk/provider';
import {
  generateText,
  isStepCount,
  jsonSchema,
  Output,
  type ToolSet,
} from 'ai';
import { z } from 'zod';
import {
  ActivityCancellationType,
  CancellationScope,
  isCancellation,
} from '@temporalio/workflow';
import { TemporalLanguageModel } from '@temporalio/vercel-ai-sdk/workflow';
import {
  E1_RECIPE_REGISTRY,
  utf8ByteLength,
  type TypedDispatchRead,
  type TypedExecutionBindings,
  type TypedMissionV1,
} from '../missions/typed-contracts.js';
import { createTypedReadTool, type TypedReadLedger } from '../tools/typed-read.js';

export type TypedRecipeId = TypedMissionV1['recipeId'];

const RESULT_SCHEMA = z.strictObject({ answer: z.string() });
const TERMINAL_BYTE_LIMIT = E1_RECIPE_REGISTRY.bounds.terminalBytes;

type ObservedCall = {
  toolCallId?: string;
  toolName?: string;
  invalid?: boolean;
  providerExecuted?: boolean;
};

type ObservedPart = { type?: string; toolCallId?: string };

type ObservedStep = {
  finishReason?: string;
  toolCalls?: readonly ObservedCall[];
  toolResults?: readonly { toolCallId?: string }[];
  content?: readonly ObservedPart[];
};

export interface TypedMissionLedger extends TypedReadLedger {
  readonly maxSteps: number;
  readonly steps: number;
  readonly toolCalls: number;
  readonly failureCode: string | undefined;
  readonly deniedCode: string | undefined;
  recordStep(): void;
  deny(code: string): void;
  fail(code: string): void;
}

export function createTypedMissionLedger(maxSteps: number): TypedMissionLedger {
  let steps = 0;
  let toolCalls = 0;
  let readCalls = 0;
  let reservedRead = false;
  let deniedCode: string | undefined;
  let failureCode: string | undefined;
  const sticky = (): boolean =>
    deniedCode !== undefined || failureCode !== undefined;

  const ledger: TypedMissionLedger = {
    get maxSteps() {
      return maxSteps;
    },
    get steps() {
      return steps;
    },
    get toolCalls() {
      return toolCalls;
    },
    get readCalls() {
      return readCalls;
    },
    get deniedCode() {
      return deniedCode;
    },
    get failureCode() {
      return failureCode;
    },
    recordStep() {
      steps += 1;
    },
    deny(code) {
      if (deniedCode === undefined) deniedCode = code;
    },
    fail(code) {
      if (failureCode === undefined) failureCode = code;
    },
    reserveRead() {
      if (sticky()) return false;
      if (reservedRead || readCalls >= 1) {
        if (deniedCode === undefined) deniedCode = 'tool-limit';
        return false;
      }
      reservedRead = true;
      return true;
    },
    recordRead() {
      readCalls += 1;
      toolCalls += 1;
      reservedRead = false;
    },
  };
  return ledger;
}

export type TypedPrepareStepResult =
  | { activeTools: readonly []; toolChoice: 'none' }
  | {
      activeTools: readonly ['read_source'];
      toolChoice: { type: 'tool'; toolName: 'read_source' };
    };

/** Deterministic prepareStep for the two E1 fixture recipes. */
export function typedPrepareStep(
  recipeId: TypedRecipeId,
  stepNumber: number,
): TypedPrepareStepResult | undefined {
  if (recipeId === 'direct.v1') {
    if (stepNumber !== 0) return undefined;
    return { activeTools: [], toolChoice: 'none' };
  }
  if (stepNumber === 0) {
    return {
      activeTools: ['read_source'],
      toolChoice: { type: 'tool', toolName: 'read_source' },
    };
  }
  if (stepNumber === 1) {
    return { activeTools: [], toolChoice: 'none' };
  }
  return undefined;
}

function registryRecipe(recipeId: TypedRecipeId) {
  const recipe = E1_RECIPE_REGISTRY.recipes.find((item) => item.id === recipeId);
  if (recipe === undefined) throw new Error('invalid-recipe');
  return recipe;
}

function verifyBindings(
  mission: TypedMissionV1,
  bindings: TypedExecutionBindings,
): void {
  if (bindings.recipeId !== mission.recipeId) throw new Error('recipe-mismatch');
  if (bindings.modelId !== E1_RECIPE_REGISTRY.modelId) {
    throw new Error('invalid-binding');
  }
  const recipe = registryRecipe(mission.recipeId);
  if (bindings.instructions !== recipe.instructions) {
    throw new Error('instruction-mismatch');
  }
  if (mission.recipeId === 'read-then-result.v1' && bindings.dispatchRead === undefined) {
    throw new Error('invalid-binding');
  }
  if (mission.recipeId === 'direct.v1' && bindings.dispatchRead !== undefined) {
    throw new Error('invalid-binding');
  }
}

function sticky(ledger: TypedMissionLedger): boolean {
  return ledger.deniedCode !== undefined || ledger.failureCode !== undefined;
}

async function rethrowIfCancelled(error?: unknown): Promise<void> {
  const scope = CancellationScope.current();
  if (scope.consideredCancelled) {
    await scope.cancelRequested;
  }
  if (error !== undefined && isCancellation(error)) throw error;
}

function validateResultOutput(value: unknown) {
  const parsed = RESULT_SCHEMA.safeParse(value);
  if (!parsed.success) {
    return { success: false as const, error: new Error('invalid-result') };
  }
  const bytes = utf8ByteLength(JSON.stringify(parsed.data));
  if (bytes === false || bytes > TERMINAL_BYTE_LIMIT) {
    return { success: false as const, error: new Error('invalid-result') };
  }
  return { success: true as const, value: parsed.data };
}

function classifyStep(
  step: ObservedStep,
  ledger: TypedMissionLedger,
  recipeId: TypedRecipeId,
  stepNumber: number,
  tools: ToolSet | undefined,
): void {
  ledger.recordStep();
  const expected = typedPrepareStep(recipeId, stepNumber);
  if (expected === undefined) {
    ledger.fail('execution-failed');
    return;
  }
  const calls = step.toolCalls ?? [];
  for (const call of calls) {
    const name = call.toolName;
    const known =
      tools === undefined
        ? false
        : typeof name === 'string' && Object.hasOwn(tools, name);
    if (!known || call.providerExecuted === true) {
      ledger.deny('tool-not-allowed');
    } else if (call.invalid === true) {
      ledger.deny('invalid-tool-input');
    }
  }
  if (ledger.failureCode === undefined && ledger.deniedCode === undefined) {
    for (const part of step.content ?? []) {
      if (part.type === 'tool-error') ledger.fail('tool-failed');
    }
  }
  const settled = new Set<string>();
  for (const result of step.toolResults ?? []) {
    if (typeof result.toolCallId === 'string') settled.add(result.toolCallId);
  }
  for (const part of step.content ?? []) {
    if (
      (part.type === 'tool-result' || part.type === 'tool-error') &&
      typeof part.toolCallId === 'string'
    ) {
      settled.add(part.toolCallId);
    }
  }
  const missing = calls.some(
    (call) =>
      typeof call.toolCallId !== 'string' || !settled.has(call.toolCallId),
  );
  if (missing) ledger.fail('unfinished-tool-call');
  if (recipeId === 'direct.v1' && calls.length > 0) {
    ledger.deny('tool-not-allowed');
  }
  if (recipeId === 'read-then-result.v1') {
    if (stepNumber === 0) {
      if (calls.length !== 1 || calls[0]?.toolName !== 'read_source') {
        ledger.fail('execution-failed');
      }
    } else if (calls.length > 0) {
      ledger.deny('tool-not-allowed');
    }
  }
}

export interface GenerateTypedMissionInput {
  mission: TypedMissionV1;
  bindings: TypedExecutionBindings;
  prompt: string;
}

export type GenerateTypedMissionResult =
  | {
      ok: true;
      value: { answer: string };
      steps: number;
      toolCalls: number;
    }
  | { ok: false; code: string; steps: number; toolCalls: number };

/** One native generateText call with deterministic typed output. */
export async function generateTypedMission(
  input: GenerateTypedMissionInput,
): Promise<GenerateTypedMissionResult> {
  await rethrowIfCancelled();
  verifyBindings(input.mission, input.bindings);
  const recipe = registryRecipe(input.mission.recipeId);
  const maxSteps = input.mission.recipeId === 'direct.v1' ? 1 : 2;
  const ledger = createTypedMissionLedger(maxSteps);
  const tools: ToolSet | undefined =
    input.mission.recipeId === 'read-then-result.v1' && input.bindings.dispatchRead
      ? createTypedReadTool(
          input.mission.missionId,
          ledger,
          input.bindings.dispatchRead,
        )
      : undefined;
  const model = new TemporalLanguageModel(E1_RECIPE_REGISTRY.modelId, {
    scheduleToCloseTimeout: '50s',
    startToCloseTimeout: '40s',
    heartbeatTimeout: '2s',
    cancellationType: ActivityCancellationType.WAIT_CANCELLATION_COMPLETED,
    retry: { maximumAttempts: 1 },
  });
  const outputSchema = jsonSchema<{ answer: string }>(
    structuredClone(E1_RECIPE_REGISTRY.result.schema) as unknown as JSONSchema7,
    { validate: validateResultOutput },
  );
  try {
    const result = await generateText({
      model,
      instructions: recipe.instructions,
      prompt: input.prompt,
      ...(tools !== undefined ? { tools } : {}),
      output: Output.object({
        name: E1_RECIPE_REGISTRY.result.name,
        schema: outputSchema,
      }),
      maxRetries: 0,
      maxOutputTokens: E1_RECIPE_REGISTRY.bounds.maxOutputTokens,
      stopWhen: [isStepCount(maxSteps), () => sticky(ledger)],
      experimental_telemetry: { isEnabled: false },
      prepareStep: ({ stepNumber }) => {
        const stepConfig = typedPrepareStep(input.mission.recipeId, stepNumber);
        if (stepConfig === undefined) {
          ledger.fail('execution-failed');
          return {};
        }
        return stepConfig;
      },
      onStepFinish: async (step) => {
        await rethrowIfCancelled();
        classifyStep(
          step as ObservedStep,
          ledger,
          input.mission.recipeId,
          ledger.steps,
          tools,
        );
      },
    });
    await rethrowIfCancelled();
    const stepList = result.steps as readonly ObservedStep[];
    const finishReason = stepList.at(-1)?.finishReason ?? result.finishReason;
    const output = result.output as { answer: string } | undefined;
    const snapshot = {
      steps: ledger.steps,
      toolCalls: ledger.toolCalls,
    };
    if (sticky(ledger)) {
      return {
        ok: false,
        code: ledger.deniedCode ?? ledger.failureCode ?? 'execution-failed',
        ...snapshot,
      };
    }
    if (ledger.steps !== maxSteps) {
      return { ok: false, code: 'execution-failed', ...snapshot };
    }
    if (
      input.mission.recipeId === 'read-then-result.v1' &&
      ledger.readCalls !== 1
    ) {
      return { ok: false, code: 'execution-failed', ...snapshot };
    }
    if (input.mission.recipeId === 'direct.v1' && ledger.readCalls !== 0) {
      return { ok: false, code: 'execution-failed', ...snapshot };
    }
    if (finishReason !== 'stop') {
      return { ok: false, code: 'execution-failed', ...snapshot };
    }
    if (output === undefined || typeof output.answer !== 'string') {
      return { ok: false, code: 'invalid-result', ...snapshot };
    }
    const terminalBytes = utf8ByteLength(JSON.stringify(output));
    if (terminalBytes === false || terminalBytes > TERMINAL_BYTE_LIMIT) {
      return { ok: false, code: 'invalid-result', ...snapshot };
    }
    return {
      ok: true,
      value: output,
      steps: ledger.steps,
      toolCalls: ledger.toolCalls,
    };
  } catch (error) {
    await rethrowIfCancelled(error);
    if (!sticky(ledger)) ledger.fail('execution-failed');
    return {
      ok: false,
      code: ledger.deniedCode ?? ledger.failureCode ?? 'execution-failed',
      steps: ledger.steps,
      toolCalls: ledger.toolCalls,
    };
  }
}