// Admitted work limits (AGT-2, AGT-3, AGT-73). Every value comes from trusted admission.
export type TurnLimits = Readonly<{
  /** Absolute deadline, host clock milliseconds. */
  deadlineAt: number;
  /** Including the final step. */
  maxSteps: number;
  /** Reserved per admitted batch; never refunded. */
  maxToolAttempts: number;
  maxCallsPerStep: number;
  /** Serialized input of one call. */
  maxToolInputBytes: number;
  /** Serialized `ok` output of one call. */
  maxToolResultBytes: number;
  maxCumulativeToolResultBytes: number;
  maxCumulativeInputTokens: number;
  maxCumulativeOutputTokens: number;
  /** Output kept for the final step. */
  finalOutputTokens: number;
  /** Within this much time of the deadline, the step is final. */
  finalTimeReserveMs: number;
  /** Tool terminal only, 1 to 3: final steps reserved for the submission. */
  submissionAttempts?: number;
  /** Tool terminal only: text answers that are reminded instead of ending the ordinary work. */
  textReminders?: number;
}>;
