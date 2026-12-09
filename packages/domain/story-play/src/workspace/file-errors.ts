import {
  type FileExistsError,
  type FileNotFoundError,
  FilesystemError,
  type IsDirectoryError,
  type NotDirectoryError,
  type StaleFileError,
} from '@mastra/core/workspace';
import { contentFailureClass } from '../content/errors.js';
import { EffectHeldError, isRolledBackConflict } from './receipts.js';
import type { QuotaViolation } from './quotas.js';

/** The model sent something this mount can never hold. Known-no-effect. */
export class InvalidWorkingPathError extends FilesystemError {
  constructor(path: string) {
    super(`invalid path: ${path}`, 'EINVAL', path);
  }
}

/** A working quota refused the write. Known-no-effect. */
export class WorkingQuotaError extends FilesystemError {
  constructor(
    path: string,
    readonly violation: QuotaViolation,
  ) {
    super(`working quota exceeded: ${violation}`, 'EQUOTA', path);
  }
}

/** A content decode was refused while the codec's worker was busy: recoverable `busy`. */
export class ContentBusyRefusal extends FilesystemError {
  constructor(path: string) {
    super('busy', 'ECONTENT_BUSY', path);
  }
}

/** A content chain failed verification: fail closed, nothing substituted (`failed`, reason `corrupt`). */
export class ContentCorruptRefusal extends FilesystemError {
  constructor(path: string) {
    super('corrupt', 'ECONTENT_CORRUPT', path);
  }
}

/** The effect an erased digest refuses: the model never reads back its own write as erased. */
export class ContentErasedRefusal extends FilesystemError {
  constructor(path: string) {
    super('content-erased', 'ECONTENT_ERASED', path);
  }
}

export type Refusal =
  | InvalidWorkingPathError
  | WorkingQuotaError
  | ContentErasedRefusal
  | ContentBusyRefusal
  | ContentCorruptRefusal
  | FileExistsError
  | FileNotFoundError
  | IsDirectoryError
  | NotDirectoryError
  | StaleFileError
  | EffectHeldError;

const isRefusal = (error: unknown): error is Refusal =>
  error instanceof FilesystemError || error instanceof EffectHeldError;

/** The owner's refusal for an error: a content failure is mapped by class, a filesystem error stands. */
export const refusalFor = (
  error: unknown,
  path: string,
): Refusal | undefined => {
  switch (contentFailureClass(error)) {
    case 'content-erased':
      return new ContentErasedRefusal(path);
    case 'busy':
      return new ContentBusyRefusal(path);
    case 'corrupt':
      return new ContentCorruptRefusal(path);
    case undefined:
      if (isRefusal(error)) {
        return error;
      }
      // A deadlock or serialization failure rolled the transaction back: known-no-effect, retryable.
      return isRolledBackConflict(error)
        ? new ContentBusyRefusal(path)
        : undefined;
  }
};
