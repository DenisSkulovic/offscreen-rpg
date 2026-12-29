/** What a start opens or reads, as the record of a failed one names it (API-95). */
export type StartupPart =
  | 'redis client'
  | 'host TLS files of DEV_API_TLS_CERT_FILE and DEV_API_TLS_KEY_FILE'
  | 'database'
  | 'story content and connections'
  | 'staff access'
  | 'application'
  | 'port';

/** A start could not open or read `failed`. The text of the cause can hold anything: never log it. */
export class CannotOpenError extends Error {
  readonly failed: StartupPart;

  constructor(failed: StartupPart, cause: unknown) {
    super(`cannot open: ${failed}`, { cause });
    this.name = 'CannotOpenError';
    this.failed = failed;
  }
}
