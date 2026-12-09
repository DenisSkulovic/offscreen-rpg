// Workflow-safe turn limits (AGT §6/§6a). Pure: no imports beyond the definition types.
// Every numeric value is a fixture limit, not a product default. No limit is model-controlled.
import type { AgentLimits, Terminal } from '../composition/definition.js';

export type TurnLimits = Readonly<{
  deadlineAt: number; // original absolute deadline (ms, host clock)
  maxSteps: number; // includes the one reserved final-only step
  maxToolAttempts: number; // reserved per accepted batch; never refunded
  maxCallsPerStep: number;
  maxToolInputBytes: number; // serialized input per call
  maxToolResultBytes: number; // serialized ok output per call
  maxCumulativeToolResultBytes: number;
  maxCumulativeInputTokens: number;
  maxCumulativeOutputTokens: number;
  finalOutputTokens: number; // reserved for the final-only step
  finalTimeReserveMs: number; // at or inside this window only the final-only step is offered
  /** Tool terminal only (1..3): attempts reserved for the final phase. Absent otherwise. */
  submissionAttempts?: number;
}>;

/** Fixture limits (AGT §6a); `deadlineAt` is the only admitted value. */
export function fixtureTurnLimits(deadlineAt: number): TurnLimits {
  return Object.freeze({
    deadlineAt,
    maxSteps: 4,
    maxToolAttempts: 4,
    maxCallsPerStep: 2,
    maxToolInputBytes: 1024,
    maxToolResultBytes: 4096,
    maxCumulativeToolResultBytes: 8192,
    maxCumulativeInputTokens: 32_768,
    maxCumulativeOutputTokens: 1024,
    finalOutputTokens: 128,
    finalTimeReserveMs: 1000,
  });
}

export type LimitsResolution =
  { ok: true; limits: TurnLimits } | { ok: false; detail: string };

const KEYS = [
  'deadlineAt',
  'maxSteps',
  'maxToolAttempts',
  'maxCallsPerStep',
  'maxToolInputBytes',
  'maxToolResultBytes',
  'maxCumulativeToolResultBytes',
  'maxCumulativeInputTokens',
  'maxCumulativeOutputTokens',
  'finalOutputTokens',
  'finalTimeReserveMs',
] as const satisfies readonly (keyof TurnLimits)[];
const POSITIVE: ReadonlySet<string> = new Set([
  'maxSteps',
  'maxCallsPerStep',
  'maxToolInputBytes',
  'maxToolResultBytes',
  'maxCumulativeToolResultBytes',
  'maxCumulativeInputTokens',
  'maxCumulativeOutputTokens',
  'finalOutputTokens',
]);

/**
 * Validates untrusted admitted limits and lowers them to the definition ceilings. Non-finite,
 * non-integer, negative, missing or extra values are refused (no clamping), so nothing is sent
 * or invoked under an unusable budget.
 */
export function resolveTurnLimits(
  value: unknown,
  ceiling: AgentLimits,
  terminal: Terminal = 'text',
): LimitsResolution {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, detail: 'limits' };
  }
  const raw = value as Record<string, unknown>;
  const toolTerminal = typeof terminal === 'object';
  const allowed: readonly string[] = toolTerminal
    ? [...KEYS, 'submissionAttempts']
    : KEYS;
  const extra = Object.keys(raw).filter((key) => !allowed.includes(key));
  if (extra.length > 0) {
    return { ok: false, detail: `limits.${extra[0]}` };
  }
  for (const key of KEYS) {
    const v = raw[key];
    if (
      typeof v !== 'number' ||
      !Number.isSafeInteger(v) ||
      v < 0 ||
      (POSITIVE.has(key) && v === 0)
    ) {
      return { ok: false, detail: `limits.${key}` };
    }
  }
  const reserved = raw.submissionAttempts;
  if (
    toolTerminal &&
    (typeof reserved !== 'number' ||
      !Number.isSafeInteger(reserved) ||
      reserved < 1 ||
      reserved > 3)
  ) {
    return { ok: false, detail: 'limits.submissionAttempts' };
  }
  const admitted = raw as TurnLimits;
  const limits: TurnLimits = {
    ...admitted,
    maxSteps: Math.min(admitted.maxSteps, ceiling.maxSteps),
    maxToolAttempts: Math.min(admitted.maxToolAttempts, ceiling.maxToolCalls),
  };
  if (limits.maxSteps < 1) {
    return { ok: false, detail: 'limits.maxSteps' };
  }
  if (limits.maxCumulativeOutputTokens <= limits.finalOutputTokens) {
    return { ok: false, detail: 'limits.finalOutputTokens' };
  }
  if (toolTerminal) {
    const need = (reserved as number) + 1;
    if (limits.maxToolAttempts < need) {
      return { ok: false, detail: 'limits.maxToolAttempts' };
    }
    if (limits.maxSteps < need) {
      return { ok: false, detail: 'limits.maxSteps' };
    }
  }
  return { ok: true, limits: Object.freeze(limits) };
}
