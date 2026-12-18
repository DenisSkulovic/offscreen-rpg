// The task's model context (AGT-21 to AGT-25, AGT-74). Workflow-safe: types only from `ai`.
// Over-cap or malformed context is refused, never truncated or sanitized.
import type { ModelMessage } from 'ai';

export type ContextCaps = Readonly<{
  /** Instructions, UTF-8 bytes. */
  instructionsBytes: number;
  /** Mission and input together, UTF-8 bytes. */
  missionInputBytes: number;
  /** One step's serialized `{ instructions, messages }`. */
  stepBytes: number;
  callIdBytes: number;
  /** Depth and node count of every JSON value in the context. */
  jsonDepth: number;
  jsonNodes: number;
}>;

/** Policy: the ceiling; a definition may only lower a cap. */
export const CONTEXT_CAPS: ContextCaps = Object.freeze({
  instructionsBytes: 64 * 1024,
  missionInputBytes: 96 * 1024,
  stepBytes: 2 * 1024 * 1024,
  callIdBytes: 128,
  jsonDepth: 16,
  jsonNodes: 4096,
});

export type ContextRefusalCode =
  'invalid-input' | 'caps-invalid' | 'text-too-large' | 'invalid-unicode';

export type ContextResult<T> =
  { ok: true; value: T } | { ok: false; code: ContextRefusalCode };

export type ModelContextInput = Readonly<{
  instructions: string;
  mission: string;
  userInput: string;
  /** Lower-only overrides of `CONTEXT_CAPS`. */
  caps?: Partial<ContextCaps>;
}>;

export type ModelContext = Readonly<{
  instructions: string;
  messages: ModelMessage[];
}>;

const encoder = new TextEncoder();
const LONE_SURROGATE = /\p{Cs}/u;

export const utf8Bytes = (text: string): number => encoder.encode(text).length;
export const serializedBytes = (value: unknown): number =>
  utf8Bytes(JSON.stringify(value));
export const wellFormed = (text: unknown): text is string =>
  typeof text === 'string' && !LONE_SURROGATE.test(text);

/** The caps with lower-only overrides applied, or undefined when an override is invalid. */
export function resolveCaps(overrides: unknown): ContextCaps | undefined {
  if (overrides === undefined) {
    return CONTEXT_CAPS;
  }
  if (overrides === null || typeof overrides !== 'object') {
    return undefined;
  }
  const caps: { -readonly [K in keyof ContextCaps]: number } = {
    ...CONTEXT_CAPS,
  };
  for (const [key, raw] of Object.entries(overrides)) {
    const value: unknown = raw;
    if (
      !isCapName(key) ||
      typeof value !== 'number' ||
      !Number.isSafeInteger(value) ||
      value < 0
    ) {
      return undefined;
    }
    caps[key] = Math.min(caps[key], value);
  }
  return Object.freeze(caps);
}

const isCapName = (key: string): key is keyof ContextCaps =>
  Object.hasOwn(CONTEXT_CAPS, key);

const nonEmpty = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0;

/** Why the initial context is refused, if it is. */
function initialRefusal(
  { instructions, mission, userInput }: ModelContextInput,
  caps: ContextCaps,
): ContextRefusalCode | undefined {
  if (
    !nonEmpty(instructions) ||
    !nonEmpty(mission) ||
    typeof userInput !== 'string'
  ) {
    return 'invalid-input';
  }
  if (![instructions, mission, userInput].every(wellFormed)) {
    return 'invalid-unicode';
  }
  const tooLarge =
    utf8Bytes(instructions) > caps.instructionsBytes ||
    utf8Bytes(mission) + utf8Bytes(userInput) > caps.missionInputBytes;
  return tooLarge ? 'text-too-large' : undefined;
}

/** The initial context: the instructions and one user message holding the mission and the input. */
export function assembleModelContext(
  input: ModelContextInput,
): ContextResult<ModelContext> {
  const caps = resolveCaps(input.caps);
  if (caps === undefined) {
    return { ok: false, code: 'caps-invalid' };
  }
  const refusal = initialRefusal(input, caps);
  if (refusal !== undefined) {
    return { ok: false, code: refusal };
  }
  const { instructions, mission, userInput } = input;
  const messages: ModelMessage[] = [
    { role: 'user', content: JSON.stringify({ mission, input: userInput }) },
  ];
  return serializedBytes({ instructions, messages }) > caps.stepBytes
    ? { ok: false, code: 'text-too-large' }
    : { ok: true, value: { instructions, messages } };
}
