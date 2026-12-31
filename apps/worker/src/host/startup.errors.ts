/** What a start opens or reaches, as the record of a failed one names it (WRK-79). */
export type StartupPart =
  | 'role'
  | 'temporal'
  | 'temporal worker'
  | 'rabbitmq'
  | 'health port'
  | 'role start';

/** A start could not open or reach `failed`. The text of the cause can hold anything: never log it. */
export class CannotReachError extends Error {
  constructor(
    readonly failed: StartupPart,
    cause: unknown,
    /** The role whose start it was, if it was one role's. */
    readonly role?: string,
  ) {
    super(`cannot reach: ${failed}`, { cause });
  }
}
