import { constants } from 'node:os';
import { StarterReleaseError } from '@offscreen/content-packages';

/** What a start opens or reads, as the record of a failed one names it (API-95). */
export type StartupPart =
  | 'redis client'
  | 'host TLS files'
  | 'database'
  | 'starter content'
  | 'story connections'
  | 'staff access'
  | 'application'
  | 'port';

/** A start could not open or read `failed`. Only its code is from a fixed list: never log the cause. */
export class CannotOpenError extends Error {
  readonly failed: StartupPart;
  readonly code: string | undefined;

  constructor(failed: StartupPart, cause: unknown) {
    super(`cannot open: ${failed}`, { cause });
    this.name = 'CannotOpenError';
    this.failed = failed;
    this.code = findKnownCode(cause);
  }
}

/** The system's code, such as `EADDRINUSE`, or that of a refused starter release. */
function findKnownCode(cause: unknown): string | undefined {
  if (cause instanceof StarterReleaseError) {
    return cause.code;
  }
  if (cause instanceof Error && 'code' in cause) {
    const { code } = cause;
    return typeof code === 'string' && Object.hasOwn(constants.errno, code)
      ? code
      : undefined;
  }
  return undefined;
}
