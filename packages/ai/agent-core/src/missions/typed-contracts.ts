/** Workflow-safe typed mission contracts and admission. No SDK or Node imports. */

export interface TypedMissionV1 {
  version: 1;
  missionId: string;
  recipeId: 'direct.v1' | 'read-then-result.v1';
  input: string;
}

export type TypedDispatchRead = (args: {
  missionId: string;
  toolName: 'read_source';
  input: { id: string };
}) => string;

export interface TypedExecutionBindings {
  recipeId: 'direct.v1' | 'read-then-result.v1';
  modelId: 'openrouter:gpt-4o-mini-openai-e1';
  instructions: string;
  dispatchRead?: TypedDispatchRead;
}

export type TypedMissionOutcomeV1 =
  | {
      status: 'completed';
      value: { answer: string };
      steps: number;
      toolCalls: number;
    }
  | {
      status: 'denied' | 'failed' | 'limit-reached';
      code: string;
      steps: number;
      toolCalls: number;
    };

export type TypedAdmission =
  | {
      ok: true;
      mission: TypedMissionV1;
      bindings: TypedExecutionBindings;
      instructions: string;
    }
  | { ok: false; code: string };

const TYPED_MISSION_KEYS = ['version', 'missionId', 'recipeId', 'input'] as const;

const BINDING_KEYS = ['recipeId', 'modelId', 'instructions'] as const;

/** Same lexical rule as `missions/validate.ts` (`UUID_V4`). */
const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const RECIPE_IDS = ['direct.v1', 'read-then-result.v1'] as const;

type RecipeId = (typeof RECIPE_IDS)[number];

const FIXTURE_MODEL_ID = 'openrouter:gpt-4o-mini-openai-e1' as const;

const INPUT_CODE_UNIT_LIMIT = 4096;

const E1_RECIPE_REGISTRY_LITERAL = {
  schemaVersion: 1,
  modelId: 'openrouter:gpt-4o-mini-openai-e1',
  recipes: [
    {
      id: 'direct.v1',
      instructions:
        'Return one JSON object with the answer field. Do not call tools.',
      phases: ['terminal'],
      tool: null,
    },
    {
      id: 'read-then-result.v1',
      instructions:
        'Call read_source exactly once. Use its result to return one JSON object with the answer field.',
      phases: ['tool', 'terminal'],
      tool: {
        name: 'read_source',
        description: 'Read pinned source',
        strict: true,
        schema: {
          type: 'object',
          properties: {
            id: {
              type: 'string',
            },
          },
          required: ['id'],
          additionalProperties: false,
        },
      },
    },
  ],
  result: {
    name: 'result_v1',
    schema: {
      type: 'object',
      properties: {
        answer: {
          type: 'string',
        },
      },
      required: ['answer'],
      additionalProperties: false,
    },
  },
  bounds: {
    maxOutputTokens: 1024,
    toolIdBytes: 128,
    toolArgsBytes: 1024,
    readIdBytes: 256,
    readResultBytes: 8192,
    terminalBytes: 8192,
  },
} as const;

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/** Immutable §2.1 fixture registry; exported from this module only. */
export const E1_RECIPE_REGISTRY = deepFreeze(
  structuredClone(E1_RECIPE_REGISTRY_LITERAL),
) as typeof E1_RECIPE_REGISTRY_LITERAL;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function deny(code: string): TypedAdmission {
  return { ok: false, code };
}

function isRecipeId(value: unknown): value is RecipeId {
  return typeof value === 'string' && (RECIPE_IDS as readonly string[]).includes(value);
}

function registryInstructions(recipeId: RecipeId): string {
  const recipe = E1_RECIPE_REGISTRY.recipes.find((item) => item.id === recipeId);
  return recipe!.instructions;
}

/**
 * UTF-8 byte length by Unicode scalar value (1/2/3/4 bytes).
 * Returns `false` when the string contains isolated UTF-16 surrogates.
 */
export function utf8ByteLength(text: string): number | false {
  let bytes = 0;
  for (let i = 0; i < text.length; ) {
    const unit = text.charCodeAt(i);
    if (unit >= 0xd800 && unit <= 0xdbff) {
      if (i + 1 >= text.length) return false;
      const next = text.charCodeAt(i + 1);
      if (next < 0xdc00 || next > 0xdfff) return false;
      const codePoint = 0x10000 + ((unit - 0xd800) << 10) + (next - 0xdc00);
      bytes += 4;
      i += 2;
      continue;
    }
    if (unit >= 0xdc00 && unit <= 0xdfff) {
      return false;
    }
    if (unit <= 0x7f) bytes += 1;
    else if (unit <= 0x7ff) bytes += 2;
    else bytes += 3;
    i += 1;
  }
  return bytes;
}

function missionInputDenied(input: string): 'invalid-mission' | 'input-limit' | null {
  if (input.trim().length === 0) return 'invalid-mission';
  if (input.length > INPUT_CODE_UNIT_LIMIT) return 'input-limit';
  if (utf8ByteLength(input) === false) return 'invalid-mission';
  return null;
}

/** E1 Workflow identity derived from a mission id. */
export function typedMissionWorkflowId(missionId: string): string {
  return `agent-core-typed-e1-${missionId}`;
}

function bindingKeysValid(raw: Record<string, unknown>): boolean {
  const keys = Object.keys(raw);
  const hasDispatch = Object.hasOwn(raw, 'dispatchRead');
  const expected = hasDispatch ? keys.length === 4 : keys.length === 3;
  if (!expected) return false;
  if (!BINDING_KEYS.every((key) => Object.hasOwn(raw, key))) return false;
  if (hasDispatch && typeof raw.dispatchRead !== 'function') return false;
  return keys.every(
    (key) =>
      (BINDING_KEYS as readonly string[]).includes(key) || key === 'dispatchRead',
  );
}

/**
 * Admit one typed mission before any effect. Bindings and registry instructions
 * must match exactly; no user-supplied capabilities beyond the strict shapes.
 */
export function admitTypedMission(
  raw: unknown,
  actualWorkflowId: string,
  rawBindings: unknown,
): TypedAdmission {
  if (!isPlainObject(raw)) return deny('invalid-mission');
  const keys = Object.keys(raw);
  if (
    keys.length !== TYPED_MISSION_KEYS.length ||
    TYPED_MISSION_KEYS.some((key) => !Object.hasOwn(raw, key))
  ) {
    return deny('invalid-mission');
  }
  if (raw.version !== 1) return deny('invalid-mission');
  if (typeof raw.missionId !== 'string' || !UUID_V4.test(raw.missionId)) {
    return deny('invalid-mission');
  }
  if (actualWorkflowId !== typedMissionWorkflowId(raw.missionId)) {
    return deny('workflow-id-mismatch');
  }
  if (!isRecipeId(raw.recipeId)) return deny('invalid-mission');
  if (typeof raw.input !== 'string') return deny('invalid-mission');
  const inputCode = missionInputDenied(raw.input);
  if (inputCode !== null) return deny(inputCode);

  if (!isPlainObject(rawBindings) || !bindingKeysValid(rawBindings)) {
    return deny('invalid-binding');
  }
  if (!isRecipeId(rawBindings.recipeId)) return deny('invalid-binding');
  if (rawBindings.recipeId !== raw.recipeId) return deny('recipe-mismatch');
  if (rawBindings.modelId !== FIXTURE_MODEL_ID) return deny('invalid-binding');
  if (typeof rawBindings.instructions !== 'string') return deny('invalid-binding');

  const expectedInstructions = registryInstructions(raw.recipeId);
  if (rawBindings.instructions !== expectedInstructions) {
    return deny('instruction-mismatch');
  }

  if (raw.recipeId === 'direct.v1' && Object.hasOwn(rawBindings, 'dispatchRead')) {
    return deny('invalid-binding');
  }

  const mission: TypedMissionV1 = {
    version: 1,
    missionId: raw.missionId,
    recipeId: raw.recipeId,
    input: raw.input,
  };

  const bindings: TypedExecutionBindings = {
    recipeId: rawBindings.recipeId,
    modelId: FIXTURE_MODEL_ID,
    instructions: rawBindings.instructions,
    ...(Object.hasOwn(rawBindings, 'dispatchRead')
      ? { dispatchRead: rawBindings.dispatchRead as TypedDispatchRead }
      : {}),
  };

  return {
    ok: true,
    mission,
    bindings,
    instructions: expectedInstructions,
  };
}