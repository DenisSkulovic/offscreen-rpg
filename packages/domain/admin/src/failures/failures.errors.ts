/** What a named step threw. */
export class StepFailed extends Error {
  constructor(
    readonly step: string,
    cause: unknown,
  ) {
    super(`step failed: ${step}`, { cause });
  }
}
