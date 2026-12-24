// The task's model context (AGT-21 to AGT-25, AGT-74). Workflow-safe: types only from `ai`.
// Over-cap or malformed context is refused, never truncated or sanitized.
import type { ModelMessage } from 'ai';
import { jsonBytes } from '../canonical-json.mapper.js';
import type {
  ContextCaps,
  ContextRefusalCode,
  ContextResult,
  ModelContext,
  ModelContextInput,
} from './context.types.js';

/** Policy: the ceiling; a definition may only lower a cap. */
export const CONTEXT_CAPS: ContextCaps = Object.freeze({
  instructionsBytes: 64 * 1024,
  inputBytes: 96 * 1024,
  stepBytes: 2 * 1024 * 1024,
  callIdBytes: 128,
  jsonDepth: 16,
  jsonNodes: 4096,
});

const encoder = new TextEncoder();
const LONE_SURROGATE = /\p{Cs}/u;

export const utf8Bytes = (text: string): number => encoder.encode(text).length;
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
  { instructions, userInput }: ModelContextInput,
  caps: ContextCaps,
): ContextRefusalCode | undefined {
  if (!nonEmpty(instructions) || !nonEmpty(userInput)) {
    return 'invalid-input';
  }
  if (![instructions, userInput].every(wellFormed)) {
    return 'invalid-unicode';
  }
  const tooLarge =
    utf8Bytes(instructions) > caps.instructionsBytes ||
    utf8Bytes(userInput) > caps.inputBytes;
  return tooLarge ? 'text-too-large' : undefined;
}

/** The initial context: the instructions and one user message holding the input as written. */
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
  const { instructions, userInput } = input;
  const messages: ModelMessage[] = [{ role: 'user', content: userInput }];
  const bytes = jsonBytes({ instructions, messages });
  return bytes === undefined || bytes > caps.stepBytes
    ? { ok: false, code: 'text-too-large' }
    : { ok: true, value: { instructions, messages } };
}
