/** What a start opens or reaches, as the record of a failed one names it (WRK-79). */
export type StartupPart =
  'role' | 'temporal' | 'temporal worker' | 'health port' | 'role start';

/** A start could not open or reach `failed`. The text of the cause can hold anything: never log it. */
export class CannotReachError extends Error {
  constructor(
    readonly failed: StartupPart,
    cause: unknown,
  ) {
    super(`cannot reach: ${failed}`, { cause });
  }
}
