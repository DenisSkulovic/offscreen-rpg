import { CALL_INPUT_BYTES, CALLS_PER_STEP, TEXT_REMINDERS } from '../limits.js';

/** Admitted turn limits from the step policy; the rest are the Storyteller's fixed bounds. */
export function calculateTurnLimits(
  policy: { steps: number; toolCalls: number; tokens: number },
  deadlineAt: number,
) {
  return {
    deadlineAt,
    maxSteps: policy.steps,
    maxToolAttempts: policy.toolCalls,
    maxCallsPerStep: CALLS_PER_STEP,
    textReminders: TEXT_REMINDERS,
    // The turn's hard stop stands above the tools' own bound, so a call over that is refused
    // by the tool, correctably, and never ends the turn here.
    maxToolInputBytes: 4 * CALL_INPUT_BYTES,
    maxToolResultBytes: 64 * 1024,
    maxCumulativeToolResultBytes: 1536 * 1024,
    maxCumulativeInputTokens: policy.tokens * 16,
    maxCumulativeOutputTokens: policy.tokens,
    finalOutputTokens: Math.floor(policy.tokens / 4),
    finalTimeReserveMs: 30_000,
    submissionAttempts: 2,
  };
}
