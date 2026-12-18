/** Admitted turn limits from the step policy; the rest are the Storyteller's fixed bounds. */
export function turnLimits(
  policy: { steps: number; toolCalls: number; tokens: number },
  deadlineAt: number,
) {
  return {
    deadlineAt,
    maxSteps: policy.steps,
    maxToolAttempts: policy.toolCalls,
    maxCallsPerStep: 4,
    maxToolInputBytes: 256 * 1024,
    maxToolResultBytes: 64 * 1024,
    maxCumulativeToolResultBytes: 1536 * 1024,
    maxCumulativeInputTokens: policy.tokens * 16,
    maxCumulativeOutputTokens: policy.tokens,
    finalOutputTokens: Math.floor(policy.tokens / 4),
    finalTimeReserveMs: 30_000,
    submissionAttempts: 2,
  };
}
